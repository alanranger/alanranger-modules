import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });

const require = createRequire(import.meta.url);
const { hashOtp, otpMatches, isHarnessEmail } = require('../lib/photo-critique/demo-otp.js');
const {
  createInvite,
  sendOtp,
  verifyOtp,
  assertCanUpload,
  addPhoto,
  addDays,
  revokeInvite,
  purgeExpired,
  inviteByMember
} = require('../lib/photo-critique/demo-invite.js');
const { spendCritiqueCredit } = require('../lib/photo-critique/credits.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { mintSession, readSession } = require('../lib/photo-critique/member-auth.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function wipeInvite(client, invite) {
  if (!invite) return;
  if (invite.member_id) {
    const { data: rows } = await client.from('critiques').select('id').eq('member_id', invite.member_id);
    for (const row of rows || []) {
      await client.from('critiques').delete().eq('id', row.id);
    }
  }
  if (invite.account_id) {
    await client.from('credit_ledger').delete().eq('account_id', invite.account_id);
    await client.from('credit_accounts').delete().eq('id', invite.account_id);
  }
  await client.from('critique_demo_invites').delete().eq('id', invite.id);
}

test('otp hash matches and harness emails are detected', () => {
  const code = '482173';
  assert.equal(otpMatches(code, hashOtp(code)), true);
  assert.equal(otpMatches('000000', hashOtp(code)), false);
  assert.equal(isHarnessEmail('a@critique-demo.test'), true);
  assert.equal(isHarnessEmail('mike@example.com'), false);
});

test('demo invite: OTP, 6 credits, re-edit cap, isolation, +1/+7, revoke, expiry', async (t) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  if (!process.env.CRITIQUE_SESSION_SECRET && !process.env.MEMBERSTACK_SECRET_KEY) {
    process.env.CRITIQUE_SESSION_SECRET = 'photo-critique-test-secret';
  }
  const client = sb();
  const stamp = Date.now();
  const emailA = `demo-pw-a-${stamp}@critique-demo.test`;
  const emailB = `demo-pw-b-${stamp}@critique-demo.test`;
  let inviteA;
  let inviteB;
  const created = [];

  t.after(async () => {
    for (const inv of created) await wipeInvite(sb(), inv);
  });

  const madeA = await createInvite(client, { name: 'Invitee A', email: emailA }, 'test');
  inviteA = madeA.invite;
  created.push(inviteA);
  assert.match(madeA.link, /invite=/);
  assert.match(madeA.paste_message, /Open my critique demo/);

  await sendOtp(client, inviteA.token, emailA);
  const { data: withOtp } = await client.from('critique_demo_invites').select('test_otp').eq('id', inviteA.id).single();
  const verified = await verifyOtp(client, inviteA.token, emailA, withOtp.test_otp);
  assert.ok(verified.session);
  assert.equal(readSession(verified.session).memberId, verified.memberId);
  inviteA = { ...inviteA, ...verified.invite, member_id: verified.memberId, account_id: verified.invite.account_id };

  const { data: grants } = await client.from('credit_ledger').select('*').eq('account_id', inviteA.account_id).gt('delta', 0);
  assert.equal(grants.length, 1);
  assert.equal(grants[0].reason, 'demo_invite');
  assert.equal(grants[0].delta, 6);

  const { data: cache } = await client.from('ms_members_cache').select('member_id').eq('member_id', verified.memberId);
  assert.equal((cache || []).length, 0);

  async function completeOne(parentId) {
    const { data: row, error } = await client.from('critiques').insert({
      member_id: verified.memberId,
      source: 'member',
      status: 'complete',
      intention: 'demo',
      parent_critique_id: parentId || null,
      critique: mockCritique({ intention: 'demo', genre: 'Landscape', route: 'A' })
    }).select('id').single();
    assert.ifError(error);
    await spendCritiqueCredit(client, {
      memberId: verified.memberId,
      critiqueId: row.id,
      email: emailA
    });
    return row.id;
  }

  const original = await completeOne(null);
  await completeOne(original);
  await assert.rejects(() => assertCanUpload(client, verified.memberId, { parentId: original }), /re-edits left/i);

  const original2 = await completeOne(null);
  await completeOne(original2);
  const original3 = await completeOne(null);
  await completeOne(original3);

  await assert.rejects(() => assertCanUpload(client, verified.memberId, {}), /used your demo/i);

  const { data: spends } = await client
    .from('credit_ledger')
    .select('id')
    .eq('account_id', inviteA.account_id)
    .eq('reason', 'critique_used');
  assert.equal((spends || []).length, 6);

  const madeB = await createInvite(client, { name: 'Invitee B', email: emailB }, 'test');
  inviteB = madeB.invite;
  created.push(inviteB);
  await sendOtp(client, inviteB.token, emailB);
  const { data: otpB } = await client.from('critique_demo_invites').select('test_otp').eq('id', inviteB.id).single();
  const verifiedB = await verifyOtp(client, inviteB.token, emailB, otpB.test_otp);
  const { data: aRows } = await client.from('critiques').select('id').eq('member_id', verified.memberId);
  const { data: bSeesA } = await client.from('critiques').select('id').eq('member_id', verifiedB.memberId).in('id', (aRows || []).map((r) => r.id));
  assert.equal((bSeesA || []).length, 0);

  const tokB = mintSession({ memberId: verifiedB.memberId, email: emailB });
  assert.notEqual(readSession(tokB).memberId, verified.memberId);

  const afterPlus = await addPhoto(client, inviteA.id);
  assert.equal(afterPlus.photos_allowed, 4);
  const afterDays = await addDays(client, inviteA.id, 7);
  assert.ok(new Date(afterDays.access_expires_at) > new Date(inviteA.access_expires_at || 0));

  const revoked = await revokeInvite(client, inviteA.id);
  assert.equal(revoked.status, 'Revoked');
  await assert.rejects(() => assertCanUpload(client, verified.memberId, {}), /revoked/i);

  await client.from('critique_demo_invites')
    .update({ access_expires_at: new Date(Date.now() - 1000).toISOString(), revoked_at: null })
    .eq('id', inviteB.id);
  const purged = await purgeExpired(client);
  assert.ok(purged.some((p) => p.id === inviteB.id));
  const stillB = await inviteByMember(client, verifiedB.memberId);
  const { data: bCrit } = await client.from('critiques').select('id').eq('member_id', verifiedB.memberId);
  assert.equal((bCrit || []).length, 0);
  assert.ok(stillB);
});
