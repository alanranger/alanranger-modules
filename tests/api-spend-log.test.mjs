import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { logApiSpend } = require('../lib/photo-critique/api-spend-log.js');
const { fundingSummary, fetchMonthSpendGbp } = require('../lib/photo-critique/api-funding.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test('api_spend_log row survives critique delete', async (t) => {
  const client = sb();
  const critiqueId = `spend-log-${crypto.randomUUID()}`;
  const { data: critique, error: insErr } = await client.from('critiques').insert({
    id: critiqueId,
    member_id: 'spend-log-test',
    source: 'test_batch',
    route: 'A',
    intention: 'test spend log',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    model: 'mock',
    cost_pence: 12.5,
    tokens_in: 100,
    tokens_out: 50
  }).select('id').single();
  if (insErr?.message?.includes('api_spend_log')) {
    t.skip('migration not applied yet');
    return;
  }
  assert.ok(critique?.id);

  const row = await logApiSpend(client, {
    critique_id: critiqueId,
    memberstack_id: 'spend-log-test',
    is_test: true,
    call_kind: 'critique',
    model: 'mock',
    usage: { input_tokens: 100, output_tokens: 50 }
  });
  assert.ok(row?.id);

  await client.from('critiques').delete().eq('id', critiqueId);
  const { data: still } = await client.from('api_spend_log').select('id').eq('id', row.id).single();
  assert.ok(still?.id);

  await client.from('api_spend_log').delete().eq('id', row.id);
});

test('funding summary matches topups seed totals', async (t) => {
  const client = sb();
  const fund = await fundingSummary(client).catch((e) => {
    if (String(e.message).includes('api_topups')) t.skip('migration not applied yet');
    throw e;
  });
  assert.equal(fund.paid.credit_usd, 300.17);
  assert.equal(fund.paid.vat_usd, 60.03);
  assert.equal(fund.paid.total_usd, 360.2);
  assert.equal(fund.display.remaining_usd, Math.round((300.17 - fund.spend.spent_usd) * 100) / 100);
  assert.ok(fund.topups.some((t) => t.receipt_no === '9BF0758D-28322921'));
  assert.equal(fund.topups.filter((t) => t.receipt_no === '2412-3673-6839').length, 1);
  assert.equal(fund.topups.filter((t) => t.receipt_no === '2563-7810-0615').length, 1);
  assert.equal(fund.topups.filter((t) => t.receipt_no === '2162-5127-6751').length, 1);
  assert.ok(Number.isFinite(fund.display.remaining_gbp_incl_vat));
  const month = await fetchMonthSpendGbp(client, new Date().toISOString().slice(0, 7));
  assert.ok(Number.isFinite(month.api_cost_pence));
});