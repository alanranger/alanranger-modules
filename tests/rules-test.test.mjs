import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  bangList,
  snapshotOf,
  runStatusOf,
  rulesTestLabel,
  inclVatGbp,
  MISSING_IMAGE_REASON
} = require('../lib/photo-critique/rules-test.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');

test('bangList keeps only warn points', () => {
  assert.deepEqual(bangList([
    { label: 'Route', text: 'ok', status: 'ok' },
    { label: 'Right edge', text: 'bright', status: 'warn' }
  ]), [{ label: 'Right edge', text: 'bright' }]);
});

test('snapshotOf captures main issue, bangs, edits, verdicts and review', () => {
  const c = mockCritique({ intention: 'quiet light', genre: 'Landscape' });
  const snap = snapshotOf(c, {
    verdict: 'partial',
    finding_marks: [{ mark: 'wrong' }],
    missed_notes: 'seed comment',
    gap_tags: ['SEE']
  });
  assert.equal(typeof snap.main_issue, 'string');
  assert.ok(snap.bang_points.see.length >= 1);
  assert.ok(snap.bang_points.technique.length >= 1);
  assert.ok(snap.edits.length >= 1);
  assert.equal(snap.stage_verdicts.see, 'partly');
  assert.equal(snap.admin_verdict, 'partial');
  assert.equal(snap.comments, 'seed comment');
});

test('runStatusOf maps complete / queued / failed', () => {
  assert.equal(runStatusOf(['complete', 'complete']), 'complete');
  assert.equal(runStatusOf(['queued', 'complete']), 'queued');
  assert.equal(runStatusOf(['failed', 'complete']), 'complete');
  assert.equal(runStatusOf(['failed', 'error']), 'failed');
});

test('rules test label and VAT helper', () => {
  assert.match(rulesTestLabel('pw-draft', new Date('2026-12-08T19:10:00Z')), /Rules test pw-draft/);
  assert.equal(inclVatGbp(10), 12);
  assert.equal(MISSING_IMAGE_REASON, 'original image no longer stored');
});
