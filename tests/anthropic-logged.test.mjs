import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { withSpendContext, createMessage, logMessageUsage } = require('../lib/photo-critique/anthropic-logged.js');
const { spendRowFromUsage } = require('../lib/photo-critique/api-spend-log.js');
const { costUsdFromUsage, costPenceFromUsage } = require('../lib/photo-critique/pricing.js');

test('createMessage refuses when Supabase is missing', async () => {
  await assert.rejects(
    () => withSpendContext({ sb: null }, () => createMessage({ model: 'mock', max_tokens: 1, messages: [] })),
    /no Supabase/
  );
});

test('spend row cost matches pricing helper (incl cache)', () => {
  const usage = {
    input_tokens: 1000,
    output_tokens: 500,
    cache_read_input_tokens: 200,
    cache_creation_input_tokens: 50
  };
  const row = spendRowFromUsage({
    model: 'claude-opus-5-5',
    usage,
    critique_id: 'x',
    is_test: true,
    call_kind: 'critique'
  });
  assert.equal(row.cost_usd, costUsdFromUsage('claude-opus-5-5', usage));
  assert.equal(row.cost_gbp, Math.round(costPenceFromUsage('claude-opus-5-5', usage)) / 100);
  assert.equal(row.cache_read_input_tokens, 200);
  assert.equal(row.cache_creation_input_tokens, 50);
});

test('script context logs is_test and script call_kind', async (t) => {
  const { createClient } = await import('@supabase/supabase-js');
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    t.skip('no supabase');
    return;
  }
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const row = await withSpendContext(
    { sb, is_test: true, call_kind: 'script:q1610-logged-script' },
    () => logMessageUsage({
      model: 'mock',
      usage: { input_tokens: 1, output_tokens: 0 },
      call_kind: 'script:q1610-logged-script',
      is_test: true
    })
  );
  assert.ok(row?.id);
  const { data } = await sb.from('api_spend_log').select('is_test, call_kind').eq('id', row.id).single();
  assert.equal(data.is_test, true);
  assert.equal(data.call_kind, 'script:q1610-logged-script');
  await sb.from('api_spend_log').delete().eq('id', row.id);
});
