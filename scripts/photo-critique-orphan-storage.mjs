/**
 * List storage objects in critique-* buckets whose critique id has no row.
 * Usage: node scripts/photo-critique-orphan-storage.mjs
 * Optional: --delete  (removes orphans via Storage API)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const { listPrefix, WORKING, THUMBS } = require('../lib/photo-critique/storage.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env.smoke.tmp');
const env = {};
for (const line of fs.readFileSync(envFile, 'utf8').split(/\n/)) {
  const i = line.indexOf('=');
  if (i < 0) continue;
  let k = line.slice(0, i).trim();
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[k] = v;
}
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const doDelete = process.argv.includes('--delete');

async function topIds(bucket) {
  const { data, error } = await sb.storage.from(bucket).list('', { limit: 1000 });
  if (error) throw new Error(`${bucket} list: ${error.message}`);
  return (data || []).map((e) => e.name).filter(Boolean);
}

const { data: rows } = await sb.from('critiques').select('id');
const live = new Set((rows || []).map((r) => r.id));
const orphans = [];
for (const bucket of [WORKING, THUMBS]) {
  const ids = await topIds(bucket);
  for (const id of ids) {
    if (live.has(id)) continue;
    const paths = await listPrefix(sb, bucket, id);
    for (const p of paths) orphans.push({ bucket, id, path: p });
  }
}
if (doDelete && orphans.length) {
  const byBucket = {};
  for (const o of orphans) (byBucket[o.bucket] = byBucket[o.bucket] || []).push(o.path);
  for (const [bucket, paths] of Object.entries(byBucket)) {
    for (let i = 0; i < paths.length; i += 50) {
      const { error } = await sb.storage.from(bucket).remove(paths.slice(i, i + 50));
      if (error) throw new Error(`${bucket} remove: ${error.message}`);
    }
  }
}
console.log(JSON.stringify({ orphan_count: orphans.length, deleted: doDelete, orphans }, null, 2));
if (orphans.length) process.exit(1);
