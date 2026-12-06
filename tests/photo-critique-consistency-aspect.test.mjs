import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { findConsistencyFlags, extractAspects, looksPositiveWarn, edgeDirections } = require('../lib/photo-critique/consistency.js');
const { retryCount } = require('../lib/photo-critique/critique-admin.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(
  fs.readFileSync(path.join(root, 'tests/fixtures/FIXTURE-checker-aspect-aware.json'), 'utf8')
);

function runCase(c) {
  return findConsistencyFlags({
    step2: c.step2 || { points: [] },
    technique_lines: c.technique_lines || [],
    edits: c.edits || []
  }).flags;
}

test('aspect-aware: none of the false-alarm patterns fire', () => {
  for (const c of fixture.false_alarms) {
    const flags = runCase(c);
    for (const feature of c.expect_no) {
      const hit = flags.find((f) => f.feature === feature);
      assert.equal(hit, undefined, `${c.id} should not raise ${feature}; got ${JSON.stringify(flags)}`);
    }
  }
});

test('aspect-aware: genuine clashes still flag, with both lines quoted', () => {
  for (const c of fixture.genuine) {
    const flags = runCase(c);
    for (const feature of c.expect) {
      const hit = flags.find((f) => f.feature === feature);
      assert.ok(hit, `${c.id} expected ${feature}; got ${JSON.stringify(flags)}`);
      if (feature === 'subject_conflict' || feature === 'sky_highlights') {
        assert.ok(hit.warn?.[0]?.text, 'warn line quoted');
        assert.ok(hit.ok?.[0]?.text, 'ok line quoted');
      }
      if (feature === 'edit_conflict') {
        assert.ok(hit.edit || hit.warn?.[0]?.text, 'edit quoted');
        assert.ok(hit.ok?.[0]?.text, 'ok line quoted');
      }
      if (feature === 'status_mismatch') {
        assert.ok(hit.text, 'warn text quoted');
      }
    }
  }
});

test('problem wording treats drift / overlap / blur as real problems', () => {
  assert.equal(looksPositiveWarn('nothing to stop the eye, and it drifts into the sky'), false);
  assert.equal(looksPositiveWarn('the post overlaps the cross-beam'), false);
  assert.equal(looksPositiveWarn('noticeably blurred'), false);
  assert.equal(looksPositiveWarn('The horizon is level and straight edge to edge with no bow.'), true);
});

test('level aspect on warn requires tilt language', () => {
  const warnAspects = extractAspects('The horizon is level and straight, but it is a crisp, clearly visible line', 'warn');
  assert.equal(warnAspects.has('level'), false);
  assert.equal(warnAspects.has('contrast'), true);
  const okAspects = extractAspects('Horizon level and straight edge to edge', 'ok');
  assert.equal(okAspects.has('level'), true);
});

test('corner / region names are not composition edges', () => {
  assert.equal(edgeDirections('Top edge', 'lost detail towards the top-right corner').has('right'), false);
  assert.equal(edgeDirections('Top edge', 'Towards the top right it has gone almost pure white').has('right'), false);
  assert.equal(edgeDirections('Right edge', 'right-hand post has comfortable space before the edge').has('right'), true);
  assert.equal(edgeDirections('Right edge', 'sits just in from the right edge').has('right'), true);
});

test('retryCount counts real AI retries only', () => {
  assert.equal(retryCount([
    { attempt: 1, stop_reason: 'a1_ok', cost_pence: 12, tokens_in: 100 },
    { attempt: 1, stop_reason: 'b_ok', cost_pence: 10, tokens_in: 80 },
    { attempt: 1, stop_reason: 'a1_points_retry', cost_pence: 0, tokens_in: 0 },
    { attempt: 2, stop_reason: 'a1_ok', cost_pence: 11, tokens_in: 90 },
    { attempt: 1, stop_reason: 'enum_normalize', cost_pence: 0, tokens_in: 0 }
  ]), 2);
  assert.equal(retryCount([
    { attempt: 1, cost_pence: 5 },
    { attempt: 1, cost_pence: 5 },
    { attempt: 1, cost_pence: 5 },
    { attempt: 1, cost_pence: 5 },
    { attempt: 1, cost_pence: 5 },
    { attempt: 1, cost_pence: 5 },
    { attempt: 1, cost_pence: 5 }
  ]), 0);
});
