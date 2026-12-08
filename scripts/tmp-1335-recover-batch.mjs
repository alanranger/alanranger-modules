/**
 * Q1335 — Re-queue stuck test_batch rows from 8 Dec 12:33 into one labelled batch.
 * Uses service role; chunks prepare_batch + submit_batch via admin API or direct lib calls.
 *
 *   node scripts/tmp-1335-recover-batch.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createClient } = require('@supabase/supabase-js');
const { prepareBatchChunk, submitBatch, requeueStuckBatch } = require('../lib/photo-critique/batch');
const { loadEnv } = await import('./load-env.mjs');
loadEnv(root, { override: false });
const vercelEnv = path.join(root, '.env.vercel.tmp');
if (fs.existsSync(vercelEnv)) {
  for (const line of fs.readFileSync(vercelEnv, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    const k = m[1].trim();
    const v = m[2].trim().replace(/^['"]|['"]$/g, '');
    process.env[k] = v;
  }
}

const LABEL = 'Recovered 8 Dec 12:33';
const BATCH_ID = '48de56d4-fe20-4d7f-b678-d99f408a8842';

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const dry = process.argv.includes('--dry');
const batchArg = process.argv.find((a) => a.startsWith('--batch='));
const batchId = batchArg ? batchArg.slice('--batch='.length) : BATCH_ID;

const { data: rows, error } = await sb
  .from('critiques')
  .select('id, batch_id, status, genre, intention, cost_pence, created_at, attempt_log')
  .eq('batch_id', batchId)
  .order('created_at', { ascending: true });

if (error) throw error;
const list = rows || [];
if (!list.length) {
  console.log('No rows in window — already recovered or wrong window.');
  process.exit(0);
}

console.log(`Found ${list.length} rows; batch_id=${batchId}`);
const preCost = list.reduce((s, r) => s + (Number(r.cost_pence) || 0), 0);
const preGenreIntentionEntries = list.map((r) => {
  const log = Array.isArray(r.attempt_log) ? r.attempt_log : [];
  return log.filter((e) => e && (e.step === 'genre' || e.step === 'intentions')).length;
});
console.log('Pre-recovery cost_pence sum:', preCost, 'genre/intentions log lines per row:', preGenreIntentionEntries.join(','));
const prepped = list.filter((r) => r.genre && r.intention).length;
console.log(`${prepped} already have genre+intention (sync cost ~${list.reduce((s, r) => s + (Number(r.cost_pence) || 0), 0)}p so far)`);

if (dry) process.exit(0);

const reset = await requeueStuckBatch(sb, batchId, LABEL);
console.log('reset', reset);

let remaining = reset.uploading || list.length;
while (remaining > 0) {
  const prep = await prepareBatchChunk(sb, batchId, 5);
  console.log('prepare', prep);
  remaining = prep.remaining;
  if (prep.failed && !prep.prepared) break;
}

const sub = await submitBatch(sb, batchId);
console.log('submit', sub);
if (sub.error) process.exit(1);

const { data: after } = await sb
  .from('critiques')
  .select('id, status, cost_pence, attempt_log, batch_provider_id')
  .eq('batch_id', batchId);
const postCost = (after || []).reduce((s, r) => s + (Number(r.cost_pence) || 0), 0);
const delta = postCost - preCost;
const byStatus = (after || []).reduce((m, r) => { m[r.status] = (m[r.status] || 0) + 1; return m; }, {});
console.log('Post-recovery cost_pence sum:', postCost, 'delta:', delta);
console.log('Status counts:', byStatus);
console.log('provider_id:', sub.provider_id || (after && after[0]?.batch_provider_id));