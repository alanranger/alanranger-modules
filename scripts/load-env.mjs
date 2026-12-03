import fs from 'node:fs';
import path from 'node:path';

/** Force-load .env.local (overrides existing process.env values). */
export function loadEnv(root, { override = true } = {}) {
  const file = path.join(root, '.env.local');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    const k = m[1].trim();
    const v = m[2].trim().replace(/^['"]|['"]$/g, '');
    if (override || !process.env[k]) process.env[k] = v;
  }
}
