import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'lib/photo-critique/booking-thankyou.js'), 'utf8');

test('automatic processOrder skips ignored decisions', () => {
  assert.match(src, /sentVia === 'automatic' && await isOrderIgnored/);
});

test('dry run path exists on poll', () => {
  assert.match(src, /if \(dryRun\) return dryRunAutomaticPoll/);
  assert.match(src, /would_send: true/);
});

test('turn off only sets live_enabled false', () => {
  const start = src.indexOf('async function setAutomaticSending');
  const fn = src.slice(start, src.indexOf('async function sendApproved'));
  assert.match(fn, /live_enabled: false/);
  assert.doesNotMatch(fn.slice(fn.indexOf('} else {')), /approval_required: true/);
});

test('auto-check plus-address is not treated as own purchase', () => {
  assert.match(src, /AUTO_CHECK_TO/);
  assert.match(src, /email === SEND_CHECK_TO \|\| email === AUTO_CHECK_TO/);
});