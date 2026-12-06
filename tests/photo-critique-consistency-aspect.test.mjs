import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { findConsistencyFlags, extractAspects, looksPositiveWarn } = require('../lib/photo-critique/consistency.js');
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

test('aspect-aware: none of the 10 false-alarm patterns fire', () => {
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
      if (feature === 'subject_conflict') {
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
