import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const {
  planSummaryFromMember,
  classifyPlan,
  syncPlanCacheIfNeeded,
  spendCritiqueCredit,
  ensureGrantForPlan,
  resolveMemberPlan,
  allowanceFromCredits,
  remainingBySource
} = require('../lib/photo-critique/credits.js');
const { createPackCheckoutSession } = require('../lib/photo-critique/packs.js');
const { packCheckoutReturnUrl, CRITIQUE_PAGE_URL, SITE_ORIGIN } = require('../lib/site-urls.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test('pack checkout success URL uses Squarespace launcher handoff', () => {
  const ok = packCheckoutReturnUrl('ok');
  const cancel = packCheckoutReturnUrl('cancelled');
  assert.ok(ok.startsWith(CRITIQUE_PAGE_URL));
  assert.ok(ok.includes('return='));
  assert.match(decodeURIComponent(ok.split('return=')[1] || ''), /\/tools\/photo-critique\?pack=ok/);
  assert.match(decodeURIComponent(cancel), /pack=cancelled/);
  assert.ok(ok.startsWith(SITE_ORIGIN));
});

test('sales snippet has no hard-coded checkout path outside site-urls origins', () => {
  const snippet = readFileSync(
    path.join(root, 'Squarespace Snippets', 'photo-critique-online-buy-buttons.html'),
    'utf8'
  );
  assert.match(snippet, /PHOTO_CRITIQUE_ONLINE/);
  assert.match(snippet, /CHECKOUT_API = AR_SITE\.APP \+ '\/api\/stripe\/create-pack-checkout'/);
  assert.doesNotMatch(snippet, /photo-critique-online\?pack=/);
});

test('none member with pack balance can spend packs after lapse', async () => {
  const client = sb();
  const memberId = `pw-1247-none-${crypto.randomUUID().slice(0, 8)}`;
  await client.from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { status: 'CANCELLED' }
  }, { onConflict: 'member_id' });
  const { data: account } = await client.from('credit_accounts').upsert({
    memberstack_id: memberId,
    email: `${memberId}@example.test`
  }, { onConflict: 'memberstack_id' }).select('*').single();
  const exp = new Date(Date.now() + 400 * 86400000).toISOString();
  await client.from('credit_ledger').insert({
    account_id: account.id,
    delta: 5,
    reason: 'pack_purchase',
    source_ref: `cs_test_${crypto.randomUUID()}`,
    expires_at: exp,
    created_by: 'test'
  });
  const a = await allowanceFromCredits(client, memberId);
  assert.equal(a.plan, 'none');
  assert.equal(a.can_buy_packs, true);
  assert.equal(a.purchased_left, 5);
  assert.equal(a.purchased_paused, false);
  const critiqueId = `pw-1247-spend-${crypto.randomUUID().slice(0, 8)}`;
  await spendCritiqueCredit(client, { memberId, critiqueId });
  const after = await remainingBySource(client, account.id);
  assert.equal(after.purchased, 4);
  await client.from('credit_ledger').delete().eq('account_id', account.id);
  await client.from('credit_accounts').delete().eq('id', account.id);
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
});

test('trial member spends monthly grant before pack credits', async () => {
  const client = sb();
  const memberId = `pw-1247-order-${crypto.randomUUID().slice(0, 8)}`;
  await client.from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: {
      is_trial: true,
      trial_end: new Date(Date.now() + 30 * 86400000).toISOString()
    }
  }, { onConflict: 'member_id' });
  const { data: account } = await client.from('credit_accounts').upsert({
    memberstack_id: memberId,
    email: `${memberId}@example.test`
  }, { onConflict: 'memberstack_id' }).select('*').single();
  const plan = await resolveMemberPlan(client, memberId);
  await ensureGrantForPlan(client, account, plan);
  await client.from('credit_ledger').insert({
    account_id: account.id,
    delta: 12,
    reason: 'pack_purchase',
    source_ref: `cs_test_${crypto.randomUUID()}`,
    expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
    created_by: 'test'
  });
  const before = await remainingBySource(client, account.id);
  assert.equal(before.purchased, 12);
  await spendCritiqueCredit(client, { memberId, critiqueId: `pw-1247-trial-${crypto.randomUUID().slice(0, 8)}` });
  const after = await remainingBySource(client, account.id);
  assert.equal(after.purchased, 12);
  await client.from('credit_ledger').delete().eq('account_id', account.id);
  await client.from('credit_accounts').delete().eq('id', account.id);
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
});

test('syncPlanCacheIfNeeded upserts trial plan from member object', async () => {
  const client = sb();
  const memberId = `pw-1247-cache-${crypto.randomUUID().slice(0, 8)}`;
  const member = {
    auth: { email: `${memberId}@example.test` },
    planConnections: [{
      status: 'trialing',
      planName: 'Academy Trial',
      trialEnd: new Date(Date.now() + 20 * 86400000).toISOString()
    }]
  };
  await syncPlanCacheIfNeeded(client, memberId, member);
  const plan = await resolveMemberPlan(client, memberId);
  assert.equal(plan.kind, 'trial');
  const summary = planSummaryFromMember(member);
  assert.equal(classifyPlan(summary).kind, 'trial');
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
});

test('trial and none can open Stripe checkout session (metadata)', { skip: !String(process.env.STRIPE_SECRET_KEY || '').startsWith('sk_test_') }, async () => {
  const client = sb();
  for (const memberId of [`pw-1247-c-t-${crypto.randomUUID().slice(0, 8)}`, `pw-1247-c-n-${crypto.randomUUID().slice(0, 8)}`]) {
    const trial = memberId.includes('-t-');
    await client.from('ms_members_cache').upsert({
      member_id: memberId,
      email: `${memberId}@example.test`,
      plan_summary: trial
        ? { is_trial: true, trial_end: new Date(Date.now() + 10 * 86400000).toISOString() }
        : { status: 'CANCELLED' }
    }, { onConflict: 'member_id' });
    const session = await createPackCheckoutSession(client, {
      memberId,
      email: `${memberId}@example.test`,
      packKey: 'critique_pack_5'
    });
    assert.match(session.url, /checkout\.stripe\.com/);
    assert.equal(session.pack.pack_key, 'critique_pack_5');
    await client.from('ms_members_cache').delete().eq('member_id', memberId);
    const { data: acct } = await client.from('credit_accounts').select('id').eq('memberstack_id', memberId).maybeSingle();
    if (acct?.id) {
      await client.from('credit_ledger').delete().eq('account_id', acct.id);
      await client.from('credit_accounts').delete().eq('id', acct.id);
    }
  }
});