import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { clampWhere, sanitizeCritiqueWhere, buildMarkers } = require('../lib/photo-critique/markers.js');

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

test('buildMarkers numbers main then step2 then technique, clusters nearby', () => {
  const { markers, byKey } = buildMarkers({
    step4: { headline: 'Flat pier', where: { x: 66, y: 31 } },
    step2: {
      points: [
        { label: 'Route', text: 'fine', status: 'ok' },
        { label: 'Separation', text: 'overlap', status: 'warn', where: { x: 33, y: 41 } },
        { label: 'Top edge', text: 'draws eye', status: 'warn', where: { x: 88, y: 9 } }
      ]
    },
    technique_lines: [
      { status: 'warn', text: 'Top-right sky brightest', where: { x: 90, y: 10 } },
      { status: 'ok', text: 'Horizon level' }
    ]
  });
  assert.equal(markers[0].kind, 'main');
  assert.equal(markers[0].glyph, '!');
  assert.ok(byKey['step2:1']);
  // Top edge + technique sky should cluster
  const top = markers.find((m) => m.keys.includes('step2:2'));
  assert.ok(top);
  assert.ok(top.keys.includes('technique:0'));
  assert.equal(markers.filter((m) => m.kind === 'warn' || m.kind === 'main').length, 3);
});
