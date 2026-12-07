import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const {
  hitCircle,
  hitHandle,
  beginDrag,
  applyDrag,
  applyPatch,
  removeShape,
  circGlyph,
  circleLetter,
  maxLetterIndex,
  outlineTopLeft
} = require('../lib/photo-critique/circle-edit.js');

const A = { n: 'A', x: 0.3, y: 0.3, rx: 0.1, ry: 0.08, label: '' };
const one = { n: 1, x: 0.5, y: 0.5, rx: 0.1, ry: 0.1, label: '' };

test('hitCircle is inside the ellipse and miss outside', () => {
  assert.equal(hitCircle({ x: 0.3, y: 0.3 }, A), true);
  assert.equal(hitCircle({ x: 0.9, y: 0.9 }, A), false);
});

test('hitHandle finds the east handle', () => {
  assert.equal(hitHandle({ x: 0.4, y: 0.3 }, A), 'e');
  assert.equal(hitHandle({ x: 0.3, y: 0.3 }, A), null);
});

test('beginDrag selects then moves an existing circle', () => {
  const d = beginDrag({ x: 0.3, y: 0.3 }, [A], null, true);
  assert.equal(d.mode, 'move');
  assert.equal(d.n, 'A');
  assert.equal(d.select, 'A');
});

test('beginDrag on empty photo starts a draw', () => {
  const d = beginDrag({ x: 0.8, y: 0.8 }, [A], null, true);
  assert.equal(d.mode, 'draw');
  assert.equal(d.select, null);
});

test('beginDrag does not draw when allowDraw is false', () => {
  const d = beginDrag({ x: 0.8, y: 0.8 }, [A], null, false);
  assert.equal(d.mode, 'none');
});

test('applyDrag move and resize patch the shape', () => {
  const moved = applyDrag({ mode: 'move', n: 1, ox: 0, oy: 0 }, { x: 0.7, y: 0.2 }, 1);
  assert.equal(moved.patch.x, 0.7);
  const resized = applyDrag(
    { mode: 'resize', n: 1, handle: 'e', start: { ...one } },
    { x: 0.7, y: 0.5 },
    1
  );
  assert.ok(resized.patch.rx > 0.1);
});

test('applyPatch and number remumbering', () => {
  const next = applyPatch([one], { n: 1, x: 0.2, y: 0.4 });
  assert.equal(next[0].x, 0.2);
  const gone = removeShape([{ n: 1 }, { n: 2 }], 1, 'number');
  assert.equal(gone[0].n, 1);
  assert.equal(gone.length, 1);
  const letters = removeShape([A, { n: 'B', x: 0.6, y: 0.6, rx: 0.05, ry: 0.05, label: '' }], 'A', 'letter');
  assert.equal(letters[0].n, 'B');
});

test('circGlyph and letter helpers', () => {
  assert.equal(circGlyph(1), '①');
  const used = new Set();
  assert.equal(circleLetter('B', used), 'B');
  used.add('B');
  assert.equal(circleLetter('', used), 'A');
  assert.equal(maxLetterIndex([{ n: 'B' }, { n: 'A' }]), 2);
});

test('outlineTopLeft sits on the ellipse at top-left', () => {
  const p = outlineTopLeft(A);
  const dx = (p.x - A.x) / A.rx;
  const dy = (p.y - A.y) / A.ry;
  assert.ok(Math.abs(dx * dx + dy * dy - 1) < 1e-9);
  assert.ok(p.x < A.x && p.y < A.y);
});
