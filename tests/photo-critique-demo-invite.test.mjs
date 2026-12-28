import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });

const require = createRequire(import.meta.url);
const { hashOtp, otpMatches, isHarnessEmail, isSmtpE2eEmail } = require('../lib/photo-critique/demo-otp.js');
const { assertOtpResendAllowed, otpSendWindow, inviteOtpPeekState } = require('../lib/photo-critique/demo-otp-mail.js');
const { assertInviteResendAllowed, INVITE_RESEND_MS } = require('../lib/photo-critique/demo-invite-mail.js');
const {
  createInvite,
  sendOtp,
  verifyOtp,
  sendInviteEmail,
  assertCanUpload,
  addPhoto,
  addDays,
  revokeInvite,
  purgeExpired,
  inviteByMember,
  decorateInvite,
  wipeHarnessDemoData,
  purgeInviteFully,
  convertDemoOnPackPurchase,
  isConvertedInvite
} = require('../lib/photo-critique/demo-invite.js');
const { grantPackPurchase } = require('../lib/photo-critique/packs.js');
const { spendCritiqueCredit } = require('../lib/photo-critique/credits.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { mintSession, readSession } = require('../lib/photo-critique/member-auth.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function countHarness() {
  const client = sb();
  const { data: invites } = await client.from('critique_demo_invites').select('id,email');
  const { data: accts } = await client.from('credit_accounts').select('id,email').eq('is_demo_invite', true);
  return {
    invites: (invites || []).filter((r) => isHarnessEmail(r.email)).length,
    accounts: (accts || []).filter((r) => isHarnessEmail(r.email)).length
  };
}

test('otp hash matches and harness emails are detected', () => {
  const code = '482173';
  assert.equal(otpMatches(code, hashOtp(code)), true);
  assert.equal(otpMatches('000000', hashOtp(code)), false);
  assert.equal(isHarnessEmail('a@critique-demo.test'), true);
  assert.equal(isHarnessEmail('mike@example.com'), false);
  assert.equal(isHarnessEmail('algenon@hotmail.com'), false);
  assert.equal(isSmtpE2eEmail('info+smtp-e2e-ab12@alanranger.com'), true);
  assert.equal(isHarnessEmail('info+smtp-e2e-ab12@alanranger.com'), false);
});

test('peek reports pending OTP and cooldown seconds', () => {
  const now = Date.now();
  assert.deepEqual(inviteOtpPeekState({}), { otp_pending: false, retry_after: 0 });
  const pending = inviteOtpPeekState({
    otp_hash: 'abc',
    otp_expires_at: new Date(now + 60000).toISOString(),
    otp_last_sent_at: new Date(now - 10000).toISOString()
  }, now);
  assert.equal(pending.otp_pending, true);
  assert.equal(pending.retry_after, 50);
});

test('invite email html has six illustrated steps', () => {
  const { buildInviteHtml, INVITE_SUBJECT, STEP_DISPLAY_W, STEP_DISPLAY_H } = require('../lib/photo-critique/demo-invite-mail.js');
  const html = buildInviteHtml({
    name: 'Mike',
    email: 'mike@example.com',
    photos_allowed: 3,
    access_days: 30,
    invite_expires_at: '2027-01-10T00:00:00.000Z',
    lapse_label: '10 Jan 2027'
  }, 'https://example.com/demo');
  assert.match(html, /Try my photo critique/);
  assert.match(html, /How it works/);
  assert.match(html, /Step 1: Your invitation/);
  assert.match(html, /Step 6: At the limit/);
  assert.match(html, /Your private demo/);
  assert.match(html, /Open my critique demo/);
  assert.match(html, /font-size:22px/);
  assert.match(html, /font-size:20px;font-weight:bold;color:#E57200/);
  assert.doesNotMatch(html, /v:roundrect/);
  assert.match(html, /#14171c/);
  assert.match(html, /class="ar-step"/);
  assert.match(html, /max-width:600px/);
  assert.match(html, /max-width:380px/);
  assert.match(html, new RegExp(`width="${STEP_DISPLAY_W}" height="${STEP_DISPLAY_H}"`));
  assert.doesNotMatch(html, /height="191"/);
  assert.doesNotMatch(html, /alanranger-modules\.vercel\.app/);
  assert.equal((html.match(/Questions\? Just reply to this email/g) || []).length, 1);
  assert.equal(INVITE_SUBJECT, 'Try my photo critique — your private demo');
});

test('invite step image width/height match file pixel ratio within 1%', async () => {
  const { buildInviteHtml, STEP_DISPLAY_W, STEP_DISPLAY_H } = require('../lib/photo-critique/demo-invite-mail.js');
  const html = buildInviteHtml({
    name: 'Mike', email: 'mike@example.com', photos_allowed: 3, access_days: 30, lapse_label: '10 Jan 2027'
  }, 'https://example.com/demo');
  const attrRatio = STEP_DISPLAY_W / STEP_DISPLAY_H;
  for (let n = 1; n <= 6; n += 1) {
    const meta = await sharp(path.join(root, `public/critique-demo/invite-email/step-${n}.jpg`)).metadata();
    const fileRatio = meta.width / meta.height;
    assert.ok(Math.abs(fileRatio - attrRatio) / attrRatio <= 0.01, `step-${n} ratio ${fileRatio}`);
    assert.match(html, new RegExp(`step-${n}\\.jpg[^"]*" width="${STEP_DISPLAY_W}" height="${STEP_DISPLAY_H}"`));
  }
});

test('invite email resend is 10 minute cooldown', () => {
  const now = Date.now();
  assertInviteResendAllowed({}, now);
  assert.throws(
    () => assertInviteResendAllowed({
      invite_sent_at: new Date(now - 60000).toISOString()
    }, now),
    /wait/
  );
  assert.equal(INVITE_RESEND_MS, 10 * 60 * 1000);
});

test('otp resend is 60s cooldown and 5 per hour', () => {
  const now = Date.now();
  assertOtpResendAllowed({}, now);
  assert.throws(
    () => assertOtpResendAllowed({ otp_last_sent_at: new Date(now - 10000).toISOString() }, now),
    /wait/
  );
  assert.throws(
    () => assertOtpResendAllowed({
      otp_last_sent_at: new Date(now - 61000).toISOString(),
      otp_hour_started_at: new Date(now - 1000).toISOString(),
      otp_sends_in_hour: 5
    }, now),
    /Too many/
  );
  const win = otpSendWindow({
    otp_hour_started_at: new Date(now - 2 * 3600000).toISOString(),
    otp_sends_in_hour: 5
  }, now);
  assert.equal(win.count, 0);
});

test('decorateInvite before sign-in uses invite allowance and lapse wording', async (t) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  const client = sb();
  const email = `demo-pw-pre-${Date.now()}@critique-demo.test`;
  t.after(async () => { await wipeHarnessDemoData(sb()); });
  const made = await createInvite(client, {
    name: 'Pre Signin', email, photos: 3, re_edits_per_photo: 2, access_days: 30
  }, 'test');
  const d = await decorateInvite(client, made.invite);
  assert.equal(d.reedits_used, 0);
  assert.equal(d.reedits_allowed, 6);
  assert.equal(d.pack_bought, 0);
  assert.equal(d.pack_used, 0);
  assert.match(d.expires_admin, /Invite lapses/);
  assert.match(d.expires_admin, /30 days access once accepted/);
  assert.equal(d.link_live, true);
  assert.equal(d.link, made.link);
  assert.match(d.link, /\/tools\/photo-critique\/demo\?invite=/);
});

test('createInvite allows 10 photos and 10 re-edits', async (t) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  const client = sb();
  const email = `demo-pw-max10-${Date.now()}@critique-demo.test`;
  t.after(async () => { await wipeHarnessDemoData(sb()); });
  const made = await createInvite(client, {
    name: 'Max Ten', email, photos: 10, re_edits_per_photo: 10, access_days: 30
  }, 'test');
  assert.equal(made.invite.photos_allowed, 10);
  assert.equal(made.invite.re_edits_per_photo, 10);
  await assert.rejects(
    () => createInvite(client, { name: 'Over', email: `over-${Date.now()}@critique-demo.test`, photos: 11 }, 'test'),
    /out of range/i
  );
  await assert.rejects(
    () => createInvite(client, { name: 'Over', email: `over-r-${Date.now()}@critique-demo.test`, re_edits_per_photo: 11 }, 'test'),
    /out of range/i
  );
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

  t.after(async () => {
    await wipeHarnessDemoData(sb());
  });

  const madeA = await createInvite(client, { name: 'Invitee A', email: emailA }, 'test');
  inviteA = madeA.invite;
  assert.match(madeA.link, /\/tools\/photo-critique\/demo\?invite=/);
  assert.match(madeA.paste_message, /Open my critique demo/);

  const firstSend = await sendOtp(client, inviteA.token, emailA);
  assert.equal(firstSend.otp_pending, true);
  assert.equal(firstSend.already_sent, false);
  const secondSend = await sendOtp(client, inviteA.token, emailA);
  assert.equal(secondSend.already_sent, true);
  assert.equal(secondSend.otp_pending, true);
  const { data: withOtp } = await client.from('critique_demo_invites').select('test_otp,otp_sends_in_hour').eq('id', inviteA.id).single();
  assert.equal(withOtp.otp_sends_in_hour, 1);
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
  await wipeHarnessDemoData(client);
  const leftover = await countHarness();
  assert.equal(leftover.invites, 0);
  assert.equal(leftover.accounts, 0);
});

test('pack purchase converts demo invite and skips expiry purge', async (t) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  const client = sb();
  const email = `demo-pack-convert-${Date.now()}@critique-demo.test`;
  t.after(async () => { await wipeHarnessDemoData(client); });
  const made = await createInvite(client, { name: 'Pack', email, photos: 1 }, 'test');
  await sendOtp(client, made.invite.token, email);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('id', made.invite.id).single();
  const verified = await verifyOtp(client, made.invite.token, email, otpRow.test_otp);
  await grantPackPurchase(client, {
    accountId: verified.invite.account_id,
    sessionId: `test_sess_${Date.now()}`,
    credits: 3,
    unitPricePence: 1200,
    packKey: 'critique_pack_3'
  });
  const converted = await convertDemoOnPackPurchase(client, verified.memberId);
  assert.equal(converted.converted, true);
  const invite = await inviteByMember(client, verified.memberId);
  assert.ok(isConvertedInvite(invite));
  await assert.rejects(() => addPhoto(client, invite.id), /pack/i);
  await assert.rejects(() => addDays(client, invite.id, 7), /days/i);
  const { data: acct } = await client.from('credit_accounts').select('converted_from_demo_at').eq('id', invite.account_id).single();
  assert.ok(acct.converted_from_demo_at);
  const decorated = await decorateInvite(client, invite);
  assert.equal(decorated.status, 'Converted');
  assert.equal(decorated.pack_bought, 3);
  assert.equal(decorated.pack_used, 0);
  assert.equal(decorated.pack_left, 3);
  const { error: insErr } = await client.from('critiques').insert({
    member_id: verified.memberId,
    source: 'member',
    status: 'complete',
    intention: 'demo',
    critique: mockCritique({ intention: 'demo', genre: 'Landscape', route: 'A' })
  });
  assert.ifError(insErr);
  await client.from('critique_demo_invites')
    .update({ access_expires_at: new Date(Date.now() - 1000).toISOString(), revoked_at: null })
    .eq('id', invite.id);
  const purged = await purgeExpired(client);
  assert.equal(purged.some((p) => p.id === invite.id), false);
  const { count } = await client.from('critiques').select('id', { count: 'exact', head: true }).eq('member_id', verified.memberId);
  assert.equal(count, 1);
  await assertCanUpload(client, verified.memberId, {});
});

test('sendInviteEmail records sent time and rate limits resend', async (t) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  const client = sb();
  const email = `demo-inv-mail-${Date.now()}@critique-demo.test`;
  t.after(async () => { await wipeHarnessDemoData(client); });
  const made = await createInvite(client, { name: 'Mail Test', email, photos: 3 }, 'test');
  const sent = await sendInviteEmail(client, made.invite.id);
  assert.ok(sent.invite_sent_at);
  assert.equal(sent.invite_send_count, 1);
  await assert.rejects(() => sendInviteEmail(client, made.invite.id), /wait/i);
});

test('purgeInviteFully removes an invite so the same email can be invited again', async (t) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  const client = sb();
  const email = `demo-purge-full-${Date.now()}@critique-demo.test`;
  t.after(async () => { await wipeHarnessDemoData(client); });
  const made = await createInvite(client, { name: 'Purge Me', email, photos: 1 }, 'test');
  await sendOtp(client, made.invite.token, email);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('id', made.invite.id).single();
  await verifyOtp(client, made.invite.token, email, otpRow.test_otp);
  const gone = await purgeInviteFully(client, made.invite.id);
  assert.equal(gone.found, true);
  const { data: leftover } = await client.from('critique_demo_invites').select('id').eq('id', made.invite.id).maybeSingle();
  assert.equal(leftover, null);
  const again = await createInvite(client, { name: 'Purge Me', email, photos: 1 }, 'test');
  assert.ok(again.invite.id);
  assert.notEqual(again.invite.id, made.invite.id);
});
