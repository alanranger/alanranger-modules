import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const {
  grantPackPurchase,
  packExpiresAt,
  addCalendarMonths,
  annualOnlyError,
  packProductName,
  PACK_TERMS,
  packPaidPence,
  packCheckoutPayable
} = require('../lib/photo-critique/packs.js');
const {
  remainingBySource,
  monthlyRemaining,
  resolveMemberPlan,
  allowanceFromCredits,
  planCredits,
  packRulesFor,
  ANNUAL_PLAN_KEY
} = require('../lib/photo-critique/credits.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function throwawayAccount(client, suffix) {
  const memberstackId = `pw-q2300-${suffix}-${crypto.randomUUID().slice(0, 8)}`;
  const { data, error } = await client.from('credit_accounts').insert({
    memberstack_id: memberstackId,
    email: `${memberstackId}@example.test`
  }).select('*').single();
  assert.equal(error, null, JSON.stringify(error));
  return data;
}

async function wipe(client, accountId) {
  await client.from('credit_ledger').delete().eq('account_id', accountId);
  await client.from('credit_accounts').delete().eq('id', accountId);
}

test('£0 Stripe total is stored as 0 pence, not the catalogue price', () => {
  assert.equal(packPaidPence({ amount_total: 0 }, 1200), 0);
  assert.equal(packPaidPence({ amount_total: 1200 }, 1200), 1200);
  assert.equal(packPaidPence({}, 1200), 1200);
});

test('pack webhook grants paid and no_payment_required, not unpaid or expired', () => {
  assert.equal(packCheckoutPayable({ payment_status: 'paid' }), true);
  assert.equal(packCheckoutPayable({ payment_status: 'no_payment_required' }), true);
  assert.equal(packCheckoutPayable({ payment_status: 'unpaid' }), false);
  assert.equal(packCheckoutPayable({ payment_status: 'unpaid', status: 'expired' }), false);
  assert.equal(packCheckoutPayable({}), false);
});

test('12 calendar months is same UTC date next year, not 365 days', () => {
  const from = new Date('2026-12-06T12:00:00.000Z');
  const next = addCalendarMonths(from, 12);
  assert.equal(next.toISOString().slice(0, 10), '2027-12-06');
  const iso = packExpiresAt(from);
  assert.equal(iso.slice(0, 10), '2027-12-06');
});

test('checkout copy matches the mock-up and prices come from DB rows', async () => {
  const client = sb();
  const { data, error } = await client
    .from('credit_plans')
    .select('plan_key, credits, price_pence')
    .like('plan_key', 'critique_pack_%')
    .eq('active', true)
    .order('credits');
  assert.equal(error, null, JSON.stringify(error));
  const byKey = Object.fromEntries((data || []).map((r) => [r.plan_key, r]));
  assert.equal(byKey.critique_pack_5.credits, 5);
  assert.equal(byKey.critique_pack_5.price_pence, 1200);
  assert.equal(byKey.critique_pack_12.credits, 12);
  assert.equal(byKey.critique_pack_12.price_pence, 2500);
  assert.equal(byKey.critique_pack_25.credits, 25);
  assert.equal(byKey.critique_pack_25.price_pence, 4500);
  assert.equal(packProductName(12), 'Photo Critique Pack: 12 critiques');
  assert.match(PACK_TERMS, /valid for 12 months from purchase/);
  assert.match(PACK_TERMS, /with or without a membership/);
  assert.match(PACK_TERMS, /No VAT is charged/);
});

test('annual allowance is read from credit_plans, not hard-coded 3', async () => {
  const n = await planCredits(sb(), ANNUAL_PLAN_KEY);
  assert.equal(n, 2);
});

test('checkout copy says packs need no membership', () => {
  assert.match(annualOnlyError('trial'), /no membership needed/i);
  assert.match(annualOnlyError('none'), /free monthly or trial critiques are used first/i);
});

test('webhook grant is idempotent on source_ref and sets +12 month expiry', async () => {
  const client = sb();
  const account = await throwawayAccount(client, 'grant');
  try {
    const sessionId = `cs_test_${crypto.randomUUID()}`;
    const first = await grantPackPurchase(client, {
      accountId: account.id,
      sessionId,
      credits: 12,
      unitPricePence: 2500,
      packKey: 'critique_pack_12'
    });
    assert.equal(first.duplicate, false);
    assert.equal(first.row.delta, 12);
    assert.equal(first.row.reason, 'pack_purchase');
    assert.equal(first.row.unit_price_pence, 2500);
    const exp = new Date(first.row.expires_at);
    const min = addCalendarMonths(new Date(Date.now() - 120000), 12);
    const max = addCalendarMonths(new Date(Date.now() + 120000), 12);
    assert.ok(exp >= min && exp <= max, first.row.expires_at);
    const second = await grantPackPurchase(client, {
      accountId: account.id,
      sessionId,
      credits: 12,
      unitPricePence: 2500,
      packKey: 'critique_pack_12'
    });
    assert.equal(second.duplicate, true);
    const { data: rows } = await client
      .from('credit_ledger')
      .select('id')
      .eq('account_id', account.id)
      .eq('reason', 'pack_purchase');
    assert.equal((rows || []).length, 1);
  } finally {
    await wipe(client, account.id);
  }
});

test('spend order is monthly first then pack; expired pack stops counting', async () => {
  const client = sb();
  const account = await throwawayAccount(client, 'spend');
  const critiqueA = `q2300-a-${crypto.randomUUID()}`;
  const critiqueB = `q2300-b-${crypto.randomUUID()}`;
  try {
    const soon = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    const later = packExpiresAt();
    const { data: monthly } = await client.from('credit_ledger').insert({
      account_id: account.id,
      delta: 1,
      reason: 'monthly_allowance',
      month_key: `q2300-${crypto.randomUUID().slice(0, 8)}`,
      expires_at: soon,
      created_by: 'q2300-test'
    }).select('*').single();
    const { data: pack } = await client.from('credit_ledger').insert({
      account_id: account.id,
      delta: 2,
      reason: 'pack_purchase',
      source_ref: `cs_test_${crypto.randomUUID()}`,
      expires_at: later,
      created_by: 'q2300-test'
    }).select('*').single();

    const first = await client.rpc('credit_spend_for_critique', {
      p_account_id: account.id,
      p_critique_id: critiqueA,
      p_created_by: 'q2300-test',
      p_allow_packs: true
    });
    assert.equal(first.error, null, JSON.stringify(first.error));
    assert.equal(first.data.grant_id, monthly.id);

    const second = await client.rpc('credit_spend_for_critique', {
      p_account_id: account.id,
      p_critique_id: critiqueB,
      p_created_by: 'q2300-test',
      p_allow_packs: true
    });
    assert.equal(second.error, null, JSON.stringify(second.error));
    assert.equal(second.data.grant_id, pack.id);

    const { purchased } = await remainingBySource(client, account.id);
    assert.equal(purchased, 1);

    await client.from('credit_ledger').update({
      expires_at: new Date(Date.now() - 86400000).toISOString()
    }).eq('id', pack.id);
    const afterExpire = await remainingBySource(client, account.id);
    assert.equal(afterExpire.purchased, 0);
    const monthlyLeft = await monthlyRemaining(client, account.id);
    assert.equal(monthlyLeft, 0);
  } finally {
    await wipe(client, account.id);
  }
});

test('lapsed member (plan none) can still spend unexpired pack credits', async () => {
  const client = sb();
  const account = await throwawayAccount(client, 'lapsed');
  const critiqueId = `q1700-lapsed-${crypto.randomUUID()}`;
  try {
    await client.from('ms_members_cache').upsert({
      member_id: account.memberstack_id,
      email: account.email,
      plan_summary: { status: 'CANCELED', is_paid: false }
    }, { onConflict: 'member_id' });
    const { data: pack } = await client.from('credit_ledger').insert({
      account_id: account.id,
      delta: 2,
      reason: 'pack_purchase',
      source_ref: `cs_test_${crypto.randomUUID()}`,
      expires_at: packExpiresAt(),
      created_by: 'q1700-test'
    }).select('*').single();
    const plan = await resolveMemberPlan(client, account.memberstack_id);
    assert.equal(plan.kind, 'none');
    const a = await allowanceFromCredits(client, account.memberstack_id);
    assert.equal(a.can_buy_packs, true);
    assert.equal(a.can_use_packs, true);
    assert.equal(a.purchased_paused, false);
    assert.equal(a.purchased_left, 2);
    const spent = await client.rpc('credit_spend_for_critique', {
      p_account_id: account.id,
      p_critique_id: critiqueId,
      p_created_by: 'q1700-test',
      p_allow_packs: true
    });
    assert.equal(spent.error, null, JSON.stringify(spent.error));
    assert.equal(spent.data.grant_id, pack.id);
  } finally {
    await client.from('ms_members_cache').delete().eq('member_id', account.memberstack_id);
    await wipe(client, account.id);
  }
});

test('resolveMemberPlan with no cache row is none (can still buy and use packs)', async () => {
  const plan = await resolveMemberPlan(sb(), 'pw-q2300-no-such-member');
  assert.equal(plan.kind, 'none');
  const rules = await packRulesFor(sb(), plan.kind);
  assert.equal(rules.can_buy_packs, true);
  assert.equal(rules.can_use_packs, true);
});
