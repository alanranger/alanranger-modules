import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { clampWhere, sanitizeCritiqueWhere, buildMarkers, markerKeyForRow, FAN_PX } = require('../lib/photo-critique/markers.js');

test('clampWhere drops invalid and clamps range', () => {
  assert.equal(clampWhere(null), null);
  assert.equal(clampWhere({ x: 'a', y: 10 }), null);
  assert.deepEqual(clampWhere({ x: -5, y: 150 }), { x: 0, y: 100 });
  assert.deepEqual(clampWhere({ x: 33.3, y: 41 }), { x: 33.3, y: 41 });
});

test('sanitizeCritiqueWhere drops bad where only', () => {
  const data = sanitizeCritiqueWhere({
    step2: {
      points: [
        { label: 'A', text: 'ok', status: 'warn', where: { x: 10, y: 20 } },
        { label: 'B', text: 'bad', status: 'warn', where: { x: 'nope', y: 1 } }
      ]
    },
    step4: { headline: 'Main', body: 'x', where: { x: 200, y: -1 } },
    technique_lines: [{ status: 'warn', text: 'sky', detail: '', where: { x: 88, y: 9 } }]
  });
  assert.deepEqual(data.step2.points[0].where, { x: 10, y: 20 });
  assert.equal(data.step2.points[1].where, undefined);
  assert.deepEqual(data.step4.where, { x: 100, y: 0 });
  assert.deepEqual(data.technique_lines[0].where, { x: 88, y: 9 });
});

test('buildMarkers never merges; nearby points stay separate and badges match', () => {
  const { markers, byKey } = buildMarkers({
    step4: { headline: 'Flat pier', where: { x: 50, y: 50 } },
    step2: {
      points: [
        { label: 'Route', text: 'fine', status: 'ok' },
        { label: 'Separation', text: 'overlap', status: 'warn', where: { x: 52, y: 50 } },
        { label: 'Top edge', text: 'draws eye', status: 'warn', where: { x: 88, y: 9 } }
      ]
    },
    technique_lines: [
      { status: 'warn', text: 'Top-right sky brightest', where: { x: 90, y: 10 } },
      { status: 'ok', text: 'Horizon level' }
    ]
  });
  assert.equal(markers.length, 4);
  assert.equal(markers[0].kind, 'main');
  assert.equal(markers[0].glyph, '!');
  assert.equal(markers[0].keys.length, 1);
  assert.ok(byKey['step2:1']);
  assert.ok(byKey['step2:2']);
  assert.ok(byKey['technique:0']);
  assert.notEqual(byKey['step2:2'], byKey['technique:0']);
  for (const m of markers) {
    assert.equal(m.keys.length, 1);
    assert.equal(byKey[m.keys[0]], m.id);
  }
});

test('two points 2% apart give two markers', () => {
  const { markers, byKey } = buildMarkers({
    step4: { headline: 'Main', where: { x: 40, y: 40 } },
    step2: {
      points: [
        { label: 'Separation', text: 'knot', status: 'warn', where: { x: 42, y: 40 } }
      ]
    }
  });
  assert.equal(markers.length, 2);
  assert.equal(markers.filter((m) => m.glyph === '!').length, 1);
  assert.ok(byKey['step4:0']);
  assert.ok(byKey['step2:0']);
  assert.notEqual(byKey['step4:0'], byKey['step2:0']);
});

test('same where fans out with pixel offsets and shared origin', () => {
  const { markers } = buildMarkers({
    step2: {
      points: [
        { label: 'Distracted elements', text: 'bird clutter', status: 'warn', where: { x: 74, y: 54 } }
      ]
    },
    technique_lines: [
      { status: 'warn', text: 'Dark bird blurred', where: { x: 74, y: 54 } }
    ]
  });
  assert.equal(markers.length, 2);
  assert.equal(markers[0].ox, markers[1].ox);
  assert.equal(markers[0].oy, markers[1].oy);
  const d0 = Math.hypot(markers[0].dx, markers[0].dy);
  const d1 = Math.hypot(markers[1].dx, markers[1].dy);
  assert.ok(Math.abs(d0 - FAN_PX) < 0.01, `fan radius 0: ${d0}`);
  assert.ok(Math.abs(d1 - FAN_PX) < 0.01, `fan radius 1: ${d1}`);
  assert.ok(d0 > 0 && d1 > 0);
});

test('markerKeyForRow maps findings rows to marker keys', () => {
  assert.equal(markerKeyForRow({ kind: 'diagnosis', index: 0 }), 'step4:0');
  assert.equal(markerKeyForRow({ kind: 'step2', index: 3 }), 'step2:3');
  assert.equal(markerKeyForRow({ kind: 'technique', index: 2 }), 'technique:2');
  assert.equal(markerKeyForRow({ kind: 'edit', index: 0 }), null);
});
