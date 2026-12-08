import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { newToken, PUBLIC_CRITIQUE_COLS } = require('../lib/photo-critique/critique-share.js');

test('share token is 128-bit URL-safe', () => {
  const t = newToken();
  assert.match(t, /^[A-Za-z0-9_-]+$/);
  assert.equal(Buffer.from(t, 'base64url').length, 16);
});

test('public critique columns omit member identity and cost', () => {
  const cols = PUBLIC_CRITIQUE_COLS;
  for (const ban of ['member_id', 'email', 'name', 'cost_pence', 'attempt_log', 'last_error']) {
    assert.equal(cols.includes(ban), false, ban);
  }
});
