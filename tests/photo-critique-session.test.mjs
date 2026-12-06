import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';
import { sessionNeedsRefresh, sessionMsLeft, REFRESH_BEFORE_MS } from '../lib/photo-critique/client-session.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');

test('sessionNeedsRefresh is true when missing or under 10 minutes', () => {
  assert.equal(sessionNeedsRefresh(null), true);
  const soon = mintSession({ memberId: 't', email: 't@test' }, 5 * 60);
  assert.equal(sessionNeedsRefresh(soon), true);
  assert.ok(sessionMsLeft(soon) < REFRESH_BEFORE_MS);
});

test('sessionNeedsRefresh is false when more than 10 minutes remain', () => {
  const ok = mintSession({ memberId: 't', email: 't@test' }, 2 * 60 * 60);
  assert.equal(sessionNeedsRefresh(ok), false);
  assert.ok(sessionMsLeft(ok) > REFRESH_BEFORE_MS);
});
