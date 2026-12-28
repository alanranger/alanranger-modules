import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { patchPreviewDecision } = require('../lib/photo-critique/booking-preview-patch.js');

function preview() {
  return {
    sections: {
      go: [{ order_id: 'a', name: 'Ann', decision: '' }, { order_id: 'b', name: 'Bob', decision: '' }],
      ask: [{ order_id: 'c', name: 'Cat', decision: '' }],
      wont: [],
      counts: { go: 2, ask: 1, wont: 0 }
    }
  };
}

test('approve tints in place and un-set clears', () => {
  const p1 = patchPreviewDecision(preview(), { order_id: 'a' }, 'approved');
  assert.equal(p1.sections.go[0].decision, 'approved');
  assert.equal(p1.sections.go[1].decision, '');
  const p2 = patchPreviewDecision(p1, { order_id: 'a' }, '');
  assert.equal(p2.sections.go[0].decision, '');
});

test('ignore stays in the list so a second click can un-set', () => {
  const p1 = patchPreviewDecision(preview(), { order_id: 'b' }, 'ignored');
  assert.equal(p1.sections.go.length, 2);
  assert.equal(p1.sections.go[1].decision, 'ignored');
  const p2 = patchPreviewDecision(p1, { order_id: 'b' }, '');
  assert.equal(p2.sections.go[1].decision, '');
});

test('ask rows patch the same way; unknown order is a no-op', () => {
  const p1 = patchPreviewDecision(preview(), { order_id: 'c' }, 'approved');
  assert.equal(p1.sections.ask[0].decision, 'approved');
  const orig = preview();
  const p2 = patchPreviewDecision(orig, { order_id: 'missing' }, 'approved');
  assert.equal(p2, orig);
});
