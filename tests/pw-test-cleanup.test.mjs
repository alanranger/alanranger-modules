import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import { loadEnv } from '../scripts/load-env.mjs';
import { cleanupPwMember } from './pw-test-cleanup.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { fetchMonthSpendGbp } = require('../lib/photo-critique/api-funding.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test('cleanup keeps api_spend_log and marks is_test', async () => {
  const client = sb();
  const memberId = `pw-q1253-${crypto.randomUUID().slice(0, 8)}`;
  const requestId = `q1253-synthetic:${memberId}`;
  const { data: critique, error } = await client.from('critiques').insert({
    member_id: memberId,
    source: 'test_batch',
    route: 'A',
    intention: 'q1253 keep spend',
    genre: 'Landscape',
    edited: false,
    status: 'complete'
  }).select('id').single();
  assert.equal(error, null, error?.message);
  const { data: spend, error: sErr } = await client.from('api_spend_log').insert({
    critique_id: critique.id,
    memberstack_id: memberId,
    is_test: false,
    call_kind: 'critique',
    model: 'mock',
    input_tokens: 1,
    output_tokens: 1,
    cost_usd: 0.01,
    cost_gbp: 0.01,
    usd_to_gbp_rate: 0.79,
    request_id: requestId
  }).select('id').single();
  assert.equal(sErr, null, sErr?.message);

  const { count: restoredBefore } = await client.from('api_spend_log')
    .select('id', { count: 'exact', head: true })
    .eq('memberstack_id', 'playwright-test-restored');
  const monthBefore = await fetchMonthSpendGbp(client, new Date().toISOString().slice(0, 7));
  await cleanupPwMember(client, memberId);

  const { data: gone } = await client.from('critiques').select('id').eq('id', critique.id).maybeSingle();
  assert.equal(gone, null);

  const { data: kept } = await client.from('api_spend_log')
    .select('id, is_test, cost_gbp, memberstack_id')
    .eq('id', spend.id)
    .single();
  assert.equal(kept.id, spend.id);
  assert.equal(kept.is_test, true);
  assert.equal(Number(kept.cost_gbp), 0.01);

  const monthAfter = await fetchMonthSpendGbp(client, new Date().toISOString().slice(0, 7));
  assert.equal(monthAfter.api_cost_gbp, monthBefore.api_cost_gbp);
  assert.ok(monthAfter.api_cost_tests_gbp >= Number((monthBefore.api_cost_tests_gbp + 0.01).toFixed(2)));

  await client.from('api_spend_log').delete().eq('request_id', requestId);
  const { count: restoredAfter } = await client.from('api_spend_log')
    .select('id', { count: 'exact', head: true })
    .eq('memberstack_id', 'playwright-test-restored');
  assert.equal(restoredAfter, restoredBefore);
});
