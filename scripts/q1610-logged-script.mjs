/**
 * Q1610 — script path must log with is_test and refuse without Supabase.
 * Does not call Anthropic (no extra spend). Writes one api_spend_log row.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { withSpendContext, logMessageUsage, createMessage } = require('../lib/photo-critique/anthropic-logged.js');

async function main() {
  try {
    await withSpendContext({ sb: null, call_kind: 'script:q1610-logged-script' }, () => createMessage({
      model: 'mock', max_tokens: 1, messages: []
    }));
    throw new Error('expected refuse without Supabase');
  } catch (e) {
    if (!String(e.message || e).includes('no Supabase')) throw e;
  }
  const row = await withSpendContext(
    { is_test: true, call_kind: 'script:q1610-logged-script' },
    () => logMessageUsage({
      model: 'mock',
      usage: { input_tokens: 1, output_tokens: 0 },
      is_test: true,
      call_kind: 'script:q1610-logged-script'
    })
  );
  if (!row?.id) throw new Error('script log row missing');
  console.log(JSON.stringify({ ok: true, id: row.id, is_test: true, call_kind: 'script:q1610-logged-script' }));
}

main().catch((e) => {
  console.error('FAILED', e.message || e);
  process.exit(1);
});
