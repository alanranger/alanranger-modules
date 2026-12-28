import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'lib/photo-critique/booking-thankyou.js'), 'utf8');
const start = src.indexOf('async function sendApproved');
const end = src.indexOf('async function enableLive');
const fn = src.slice(start, end);

test('approval Send uses sendOneLive, never replayOrder', () => {
  assert.match(fn, /sendOneLive/);
  assert.doesNotMatch(fn, /replayOrder/);
  assert.match(fn, /test_inbox: false/);
});
