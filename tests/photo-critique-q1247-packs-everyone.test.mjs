import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const {
  packRulesFor,
  planSummaryFromMember,
  classifyPlan,
  syncPlanCacheIfNeeded,
  spendCritiqueCredit,
  remainingBySource,
  allowanceFromCredits,
  ensureAccount
} = require('../lib/photo-critique/credits.js');
const {
  createPackCheckoutSession,
  grantPackPurchase,
  packExpiresAt,
  addCalendarMonths
} = require('../lib/photo-critique/packs.js');
const { packCheckoutReturnUrl, PATHS, APP_ORIGIN } = require('../lib/site-urls.js');

const SNIPPET = path.join(root, 'Squarespace Snippets', 'photo-critique-online-buy-buttons.html');
const TEST_STRIPE = String(process.env.STRIPE_SECRET_KEY || '').startsWith('sk_test_');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function wipeMember(client, memberId) {
  const { data: account } = await client
    .from('credit_accounts')
    .select('id')
    .eq('memberstack_id', memberId)
    .maybeSingle();
  if (account?.id) {
    await client.from('credit_ledger').delete().eq('account_id', account.id);
    await client.from('credit_accounts').delete().eq('id', account.id);
  }
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
}

test('trial purchased_paused is false when packs are held', async () => {
  const client = sb();
  const memberId = `pw-q1247-pause-${crypto.randomUUID().slice(0, 8)}`;
  try {
    await client.from('ms_members_cache').upsert({
      member_id: memberId,
      email: `${memberId}@example.test`,
      plan_summary: { is_trial: true, trial_end: new Date(Date.now() + 14 * 86400000).toISOString() }
    }, { onConflict: 'member_id' });
    const account = await ensureAccount(client, {
      memberstackId: memberId,
      email: `${memberId}@example.test`
    });
    await grantPackPurchase(client, {
      accountId: account.id,
      sessionId: `cs_test_${crypto.randomUUID()}`,
      credits: 5,
      unitPricePence: 1200,
      packKey: 'critique_pack_5',
      createdBy: 'q1247-test'
    });
    const a = await allowanceFromCredits(client, memberId);
    assert.equal(a.plan, 'trial');
    assert.equal(a.can_buy_packs, true);
    assert.equal(a.can_use_packs, true);
    assert.equal(a.purchased_paused, false);
    assert.ok(a.purchased_left >= 5);
  } finally {
    await wipeMember(client, memberId);
  }
});

test('allowanceFromCredits syncs cache and grants trial when cache row is missing', async () => {
  const client = sb();
  const memberId = `pw-q1423-allow-${crypto.randomUUID().slice(0, 8)}`;
  const member = {
    id: memberId,
    status: 'ACTIVE',
    auth: { email: `${memberId}@example.test` },
    planConnections: [{
      status: 'trialing',
      planId: 'pln_academy-trial-30-days--wb7v0hbh',
      planName: '30-day free trial',
      trialEnd: new Date(Date.now() + 14 * 86400000).toISOString()
    }]
  };
  try {
    const a = await allowanceFromCredits(client, memberId, { member, email: member.auth.email });
    assert.equal(a.plan, 'trial');
    assert.ok(Number(a.allowance) >= 1);
    assert.ok(Number(a.left) >= 1);
    const { data: cache } = await client
      .from('ms_members_cache')
      .select('plan_summary')
      .eq('member_id', memberId)
      .maybeSingle();
    assert.equal(classifyPlan(cache.plan_summary).kind, 'trial');
    const a2 = await allowanceFromCredits(client, memberId, { member, email: member.auth.email });
    assert.equal(a2.left, a.left);
    const { data: account } = await client
      .from('credit_accounts')
      .select('id')
      .eq('memberstack_id', memberId)
      .maybeSingle();
    const { count } = await client
      .from('credit_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', account.id)
      .eq('reason', 'monthly_allowance')
      .eq('month_key', 'trial');
    assert.equal(count, 1);
  } finally {
    await wipeMember(client, memberId);
  }
});

test('syncPlanCacheIfNeeded writes trial from the live Memberstack member', async () => {
  const client = sb();
  const memberId = `pw-q1247-sync-${crypto.randomUUID().slice(0, 8)}`;
  const member = {
    id: memberId,
    status: 'ACTIVE',
    auth: { email: `${memberId}@example.test` },
    planConnections: [{
      status: 'trialing',
      planId: 'pln_academy-trial-30-days--wb7v0hbh',
      planName: '30-day free trial'
    }]
  };
  try {
    const summary = planSummaryFromMember(member);
    assert.equal(classifyPlan(summary).kind, 'trial');
    await syncPlanCacheIfNeeded(client, memberId, member);
    const { data } = await client
      .from('ms_members_cache')
      .select('plan_summary')
      .eq('member_id', memberId)
      .maybeSingle();
    assert.equal(classifyPlan(data.plan_summary).kind, 'trial');
  } finally {
    await wipeMember(client, memberId);
  }
});

test('first spend uses the trial grant, not the pack', async () => {
  const client = sb();
  const memberId = `pw-q1247-spend-${crypto.randomUUID().slice(0, 8)}`;
  try {
    await client.from('ms_members_cache').upsert({
      member_id: memberId,
      email: `${memberId}@example.test`,
      plan_summary: { is_trial: true, trial_end: new Date(Date.now() + 14 * 86400000).toISOString() }
    }, { onConflict: 'member_id' });
    await allowanceFromCredits(client, memberId);
    const { data: account } = await client
      .from('credit_accounts')
      .select('id')
      .eq('memberstack_id', memberId)
      .maybeSingle();
    const { data: trialGrant } = await client
      .from('credit_ledger')
      .select('id')
      .eq('account_id', account.id)
      .eq('reason', 'monthly_allowance')
      .eq('month_key', 'trial')
      .maybeSingle();
    assert.ok(trialGrant?.id, 'trial grant missing');
    await grantPackPurchase(client, {
      accountId: account.id,
      sessionId: `cs_test_${crypto.randomUUID()}`,
      credits: 12,
      unitPricePence: 2500,
      packKey: 'critique_pack_12',
      createdBy: 'q1247-test'
    });
    const spent = await spendCritiqueCredit(client, {
      memberId,
      critiqueId: `q1247-${crypto.randomUUID()}`
    });
    assert.equal(spent.grant_id, trialGrant.id);
    const src = await remainingBySource(client, account.id);
    assert.equal(src.purchased, 12);
  } finally {
    await wipeMember(client, memberId);
  }
});

test('pack checkout return URLs go through the Squarespace launcher', () => {
  const ok = packCheckoutReturnUrl('ok');
  const cancel = packCheckoutReturnUrl('cancelled');
  assert.ok(ok.startsWith('https://www.alanranger.com' + PATHS.CRITIQUE_PAGE));
  assert.match(ok, /return=/);
  const ret = decodeURIComponent(new URL(ok).searchParams.get('return'));
  assert.ok(ret.startsWith(APP_ORIGIN + PATHS.CRITIQUE_TOOL));
  assert.match(ret, /pack=ok/);
  const cancelRet = decodeURIComponent(new URL(cancel).searchParams.get('return'));
  assert.match(cancelRet, /pack=cancelled/);
});

test('buy-buttons snippet has no hard-coded URLs outside SITE PATHS', () => {
  const html = fs.readFileSync(SNIPPET, 'utf8');
  assert.match(html, /PHOTO_CRITIQUE_ONLINE: '\/photo-critique-online'/);
  assert.match(html, /ACADEMY_LOGIN: '\/academy\/login'/);
  assert.match(html, /data-ar-pco-buy-version="1.2.0"/);
  assert.doesNotMatch(html, /start=trial/);
  assert.doesNotMatch(html, /openTrialSignup/);
  assert.doesNotMatch(html, /ar_pco_pending_pack_key/);
  assert.doesNotMatch(html, /TRIAL_PRICE/);
  assert.doesNotMatch(html, /data-ms-modal="signup"/);
  assert.match(html, /arp_signup_source_v1/);
  const withoutPaths = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\/ SITE PATHS[\s\S]*?\/\/ END SITE PATHS/, '');
  assert.equal(withoutPaths.includes('https://www.alanranger.com'), false);
  assert.equal(withoutPaths.includes('https://alanranger-modules.vercel.app'), false);
  assert.equal(withoutPaths.includes('/tools/photo-critique'), false);
});

test('trial and none create-pack-checkout are allowed in Stripe test mode', { skip: !TEST_STRIPE }, async () => {
  const client = sb();
  const trialId = `pw-q1247-buy-t-${crypto.randomUUID().slice(0, 8)}`;
  const noneId = `pw-q1247-buy-n-${crypto.randomUUID().slice(0, 8)}`;
  try {
    await client.from('ms_members_cache').upsert({
      member_id: trialId,
      email: `${trialId}@example.test`,
      plan_summary: { is_trial: true, trial_end: new Date(Date.now() + 14 * 86400000).toISOString() }
    }, { onConflict: 'member_id' });
    await client.from('ms_members_cache').upsert({
      member_id: noneId,
      email: `${noneId}@example.test`,
      plan_summary: { status: 'CANCELED', is_paid: false }
    }, { onConflict: 'member_id' });
    const trial = await createPackCheckoutSession(client, {
      memberId: trialId,
      email: `${trialId}@example.test`,
      packKey: 'critique_pack_12'
    });
    assert.equal(trial.pack.pack_key, 'critique_pack_12');
    assert.match(trial.url, /checkout\.stripe\.com/);
    const none = await createPackCheckoutSession(client, {
      memberId: noneId,
      email: `${noneId}@example.test`,
      packKey: 'critique_pack_5'
    });
    assert.equal(none.pack.pack_key, 'critique_pack_5');
    assert.match(none.url, /checkout\.stripe\.com/);
  } finally {
    await wipeMember(client, trialId);
    await wipeMember(client, noneId);
  }
});

test('pack expiry helper is +12 calendar months', () => {
  const from = new Date('2026-12-09T12:00:00.000Z');
  assert.equal(addCalendarMonths(from, 12).toISOString().slice(0, 10), '2027-12-09');
  assert.equal(packExpiresAt(from).slice(0, 10), '2027-12-09');
});
