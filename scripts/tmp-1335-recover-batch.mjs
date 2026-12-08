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
const envPath = path.join(root, '.env.smoke.tmp');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\n/)) {
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    if (!process.env[k]) process.env[k] = line.slice(i + 1).trim();
  }
}

const LABEL = 'Recovered 8 Dec 12:33';
const WINDOW_START = '2026-12-08T12:33:00Z';
const WINDOW_END = '2026-12-08T12:35:00Z';

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const dry = process.argv.includes('--dry');

const { data: rows, error } = await sb
  .from('critiques')
  .select('id, batch_id, status, genre, intention, cost_pence, created_at')
  .eq('source', 'test_batch')
  .gte('created_at', WINDOW_START)
  .lte('created_at', WINDOW_END)
  .order('created_at', { ascending: true });

if (error) throw error;
const list = rows || [];
if (!list.length) {
  console.log('No rows in window — already recovered or wrong window.');
  process.exit(0);
}

const batchId = list[0].batch_id;
const sameBatch = list.every((r) => r.batch_id === batchId);
if (!sameBatch) console.warn('Warning: rows span multiple batch_ids; using first', batchId);

console.log(`Found ${list.length} rows; batch_id=${batchId}`);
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