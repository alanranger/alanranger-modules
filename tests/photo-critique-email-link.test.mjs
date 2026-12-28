import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const {
  mintEmailLink,
  readEmailLink,
  parseEmailLink,
  destPath,
  destWithSession,
  fallbackSignInUrl,
  emailLinkUrl
} = require('../lib/photo-critique/email-link.js');
const { PATHS } = require('../lib/site-urls.js');

const base = {
  memberId: 'demo_abc',
  email: 'info+email-proof@alanranger.com',
  inviteToken: 'inv-token',
  critiqueId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
};

test('email link is dest-bound HMAC and reusable while valid', () => {
  const t = mintEmailLink({ ...base, dest: 'reedit' });
  const a = readEmailLink(t);
  const b = readEmailLink(t);
  assert.equal(a.dest, 'reedit');
  assert.equal(a.id, base.critiqueId);
  assert.equal(a.inv, base.inviteToken);
  assert.equal(b.dest, 'reedit');
  assert.doesNotMatch(t, /CRITIQUE_SESSION|MEMBERSTACK/);
});

test('tampered dest fails HMAC', () => {
  const t = mintEmailLink({ ...base, dest: 'reedit' });
  const raw = t.slice('el.'.length);
  const [payload] = raw.split('.');
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  data.dest = 'result';
  const bad = `el.${Buffer.from(JSON.stringify(data)).toString('base64url')}.${raw.split('.')[1]}`;
  assert.equal(readEmailLink(bad), null);
});

test('dest paths match re-edit, result, home', () => {
  assert.match(destPath({ dest: 'reedit', id: base.critiqueId, inv: 'x' }), /parent=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/);
  assert.match(destPath({ dest: 'result', id: 'child-id' }), /\/tools\/photo-critique\/child-id/);
  assert.match(destPath({ dest: 'home', inv: 'x' }), /\/tools\/photo-critique/);
});

test('expired token falls back to demo sign-in with return-to', () => {
  const t = mintEmailLink({ ...base, dest: 'reedit', ttlSec: -10 });
  const parsed = parseEmailLink(t);
  assert.equal(parsed.expired, true);
  assert.equal(readEmailLink(t), null);
  const fb = fallbackSignInUrl(parsed.data);
  assert.match(fb, new RegExp(PATHS.CRITIQUE_DEMO.replace('/', '\\/')));
  assert.match(fb, /invite=inv-token/);
  assert.match(fb, /parent=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/);
});

test('expired result token keeps next= critique path', () => {
  const t = mintEmailLink({ ...base, dest: 'result', ttlSec: -5 });
  const fb = fallbackSignInUrl(parseEmailLink(t).data);
  assert.match(fb, /next=/);
  assert.match(fb, /photo-critique/);
});

test('invite dest falls back to the code sign-in page', () => {
  const fb = fallbackSignInUrl({ dest: 'invite', inv: 'inv-token' });
  assert.match(fb, /\/tools\/photo-critique\/demo/);
  assert.match(fb, /invite=inv-token/);
});

test('emailLinkUrl points at consume route', () => {
  const href = emailLinkUrl({ ...base, dest: 'home' });
  assert.match(href, /\/api\/photo-critique\/email-link\?t=/);
});

test('destWithSession adds session without dropping parent', () => {
  const url = destWithSession({ dest: 'reedit', id: base.critiqueId, inv: 'x' }, 'critique_session.abc.def');
  assert.match(url, /parent=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/);
  assert.match(url, /session=critique_session/);
  assert.match(url, /demo=1/);
});
