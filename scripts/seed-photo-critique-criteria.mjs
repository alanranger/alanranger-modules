/**
 * Seed critique criteria v1.9 from the inbox skill file (or repo copy).
 * Usage: node scripts/seed-photo-critique-criteria.mjs [path-to-skill.md]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    const k = m[1].trim();
    if (!process.env[k]) process.env[k] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
}

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const skillPath = process.argv[2]
  || path.join(root, 'lib/photo-critique/criteria-v1.9.md')
  || 'C:/Users/alan/Google Drive/Claude shared resources/Claude Questions for Cursor/photo-critique-SKILL.md';

const candidates = [
  process.argv[2],
  path.join(root, 'lib/photo-critique/criteria-v1.9.md'),
  'C:/Users/alan/Google Drive/Claude shared resources/Claude Questions for Cursor/photo-critique-SKILL.md'
].filter(Boolean);

const file = candidates.find((p) => fs.existsSync(p));
if (!file) {
  console.error('skill file not found');
  process.exit(1);
}

const text = fs.readFileSync(file, 'utf8');
const sb = createClient(url, key);

const { data: existing } = await sb.from('critique_criteria_versions').select('id, version_label').eq('is_live', true).maybeSingle();
if (existing) {
  console.log('live already', existing.id, existing.version_label);
  process.exit(0);
}

const { data, error } = await sb.from('critique_criteria_versions').insert({
  version_label: 'v1.9',
  full_text: text,
  approved_by: 'seed',
  is_live: true,
  notes: 'Seeded from photo-critique-SKILL.md on first build'
}).select('id, version_label, is_live').single();

if (error) {
  console.error(error);
  process.exit(1);
}
console.log(JSON.stringify(data));
