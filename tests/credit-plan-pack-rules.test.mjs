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
  packRulesFor,
  packRulesFromRow,
  PACK_RULES_DENY,
  allowanceFromCredits
} = require('../lib/photo-critique/credits.js');
const { assertCanBuyPacks } = require('../lib/photo-critique/packs.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test('packRulesFromRow denies when row is missing', () => {
  assert.deepEqual(packRulesFromRow(null), PACK_RULES_DENY);
});

test('seeded rules: annual, trial and none can buy and use packs', async () => {
  const client = sb();
  const annual = await packRulesFor(client, 'annual');
  const trial = await packRulesFor(client, 'trial');
  const none = await packRulesFor(client, 'none');
  assert.equal(annual.can_buy_packs, true);
  assert.equal(annual.can_use_packs, true);
  assert.equal(trial.can_buy_packs, true);
  assert.equal(trial.can_use_packs, true);
  assert.equal(none.can_buy_packs, true);
  assert.equal(none.can_use_packs, true);
});

test('unknown plan kind is not allowed', async () => {
  const rules = await packRulesFor(sb(), `pw-missing-${crypto.randomUUID().slice(0, 8)}`);
  assert.deepEqual(rules, PACK_RULES_DENY);
});

test('unlimited admin on annual plan inherits can_buy_packs from credit_plans', async () => {
  const client = sb();
  const memberId = `pw-q2350-u-${crypto.randomUUID().slice(0, 8)}`;
  await client.from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
  const a = await allowanceFromCredits(client, memberId, { unlimited: true });
  assert.equal(a.unlimited, true);
  assert.equal(a.can_buy_packs, true);
  assert.equal(a.can_use_packs, true);
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
  const { data: acct } = await client.from('credit_accounts').select('id').eq('memberstack_id', memberId).maybeSingle();
  if (acct?.id) await client.from('credit_accounts').delete().eq('id', acct.id);
});

test('unlimited admin with no plan inherits none flags (can buy and use packs)', async () => {
  const client = sb();
  const memberId = `pw-q2350-n-${crypto.randomUUID().slice(0, 8)}`;
  const a = await allowanceFromCredits(client, memberId, { unlimited: true });
  assert.equal(a.unlimited, true);
  assert.equal(a.can_buy_packs, true);
  assert.equal(a.can_use_packs, true);
  const { data: acct } = await client.from('credit_accounts').select('id').eq('memberstack_id', memberId).maybeSingle();
  if (acct?.id) await client.from('credit_accounts').delete().eq('id', acct.id);
});

test('non-admin annual member pack flags unchanged', async () => {
  const client = sb();
  const memberId = `pw-q2350-m-${crypto.randomUUID().slice(0, 8)}`;
  await client.from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
  const a = await allowanceFromCredits(client, memberId, { unlimited: false });
  assert.equal(a.unlimited, false);
  assert.equal(a.can_buy_packs, true);
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
  const { data: acct } = await client.from('credit_accounts').select('id').eq('memberstack_id', memberId).maybeSingle();
  if (acct?.id) {
    await client.from('credit_ledger').delete().eq('account_id', acct.id);
    await client.from('credit_accounts').delete().eq('id', acct.id);
  }
});

test('trial with buy+use flags allows checkout and is not purchased_paused', async () => {
  const client = sb();
  const memberId = `pw-1247-t-${crypto.randomUUID().slice(0, 8)}`;
  await client.from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { is_trial: true, trial_end: new Date(Date.now() + 30 * 86400000).toISOString() }
  }, { onConflict: 'member_id' });
  const a = await allowanceFromCredits(client, memberId, { unlimited: false });
  assert.equal(a.can_buy_packs, true);
  assert.equal(a.can_use_packs, true);
  assert.equal(a.purchased_paused, false);
  assert.doesNotThrow(() => assertCanBuyPacks({ can_buy_packs: true, can_use_packs: true }, 'trial'));
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
  const { data: acct } = await client.from('credit_accounts').select('id').eq('memberstack_id', memberId).maybeSingle();
  if (acct?.id) {
    await client.from('credit_ledger').delete().eq('account_id', acct.id);
    await client.from('credit_accounts').delete().eq('id', acct.id);
  }
});

test('checkout still 403 when plan rules deny buy', () => {
  const flipped = packRulesFromRow({ can_buy_packs: true, can_use_packs: false });
  assert.equal(flipped.can_buy_packs, true);
  assert.doesNotThrow(() => assertCanBuyPacks(flipped, 'trial'));
  assert.throws(
    () => assertCanBuyPacks(PACK_RULES_DENY, 'trial'),
    (err) => err.code === 'NOT_ANNUAL' && err.status === 403
  );
});
