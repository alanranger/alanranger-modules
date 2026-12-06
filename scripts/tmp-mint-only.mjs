/**
 * Mint an admin critique session for live scripts.
 * REQUIRES CRITIQUE_TEST_MEMBER_ID (no live-scenario-admin default).
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const t = fs.readFileSync(path.join(root, '.env.smoke.tmp'), 'utf8');
const env = {};
for (const line of t.split(/\n/)) {
  const i = line.indexOf('=');
  if (i < 0) continue;
  let k = line.slice(0, i).trim();
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[k] = v;
}

const memberId = (process.env.CRITIQUE_TEST_MEMBER_ID || env.CRITIQUE_TEST_MEMBER_ID || '').trim();
if (!memberId) {
  console.error('CRITIQUE_TEST_MEMBER_ID is required (e.g. mem_cmlawp8jq09ka0sqe90ya793t). No default.');
  process.exit(1);
}
if (memberId === 'live-scenario-admin') {
  console.error('Refusing member_id=live-scenario-admin. Set a real Memberstack id.');
  process.exit(1);
}

const secret = env.CRITIQUE_SESSION_SECRET || env.MEMBERSTACK_SECRET_KEY;
if (!secret) {
  console.error('CRITIQUE_SESSION_SECRET or MEMBERSTACK_SECRET_KEY required');
  process.exit(1);
}

const email = (process.env.CRITIQUE_TEST_EMAIL || env.CRITIQUE_TEST_EMAIL || 'info@alanranger.com').trim();
const exp = Math.floor(Date.now() / 1000) + 7200;
const payload = Buffer.from(JSON.stringify({
  sub: memberId,
  email,
  admin: true,
  exp
})).toString('base64url');
const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
const token = `critique_session.${payload}.${sig}`;
fs.writeFileSync(path.join(root, '.tmp-smoke-token.txt'), token);
console.log(JSON.stringify({ memberId, email, token_file: '.tmp-smoke-token.txt' }));
console.log(token);
