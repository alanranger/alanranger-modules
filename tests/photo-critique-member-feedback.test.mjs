import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { mockCritique } = require('../lib/photo-critique/schema.js');
const {
  buildMemberFeedbackPayload,
  validateCircles,
  canWriteFeedback,
  allowedPointKeys,
  ellipseFromDrag
} = require('../lib/photo-critique/member-feedback.js');
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');

function withWheres(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 80, y: 40 };
  out.step2.points[3].where = { x: 85, y: 50 };
  out.technique_lines[2].where = { x: 78, y: 55 };
  return out;
}

test('unknown keys and bad coords are rejected', () => {
  const critique = withWheres(mockCritique({ intention: 'quiet light', genre: 'Landscape' }));
  const allowed = allowedPointKeys(critique);
  assert.ok(allowed.has('step4:0'));
  assert.ok(allowed.has('step2:3'));
  const badKey = buildMemberFeedbackPayload(
    { point_marks: [{ key: 'step2:99', mark: 'agree' }] },
    critique
  );
  assert.equal(badKey.ok, false);
  const badCoord = validateCircles([{ x: 1.4, y: 0.2, rx: 0.1, ry: 0.1 }]);
  assert.equal(badCoord.ok, false);
});

test('valid marks and circles are accepted', () => {
  const critique = withWheres(mockCritique({ intention: 'quiet light', genre: 'Landscape' }));
  const ok = buildMemberFeedbackPayload({
    point_marks: [{ key: 'step4:0', mark: 'agree' }, { key: 'step2:3', mark: 'not_right', comment: 'test' }],
    circles: [{ x: 0.8, y: 0.2, rx: 0.05, ry: 0.08, label: 'sky' }],
    usefulness: 'quite'
  }, critique);
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.payload.circles[0].n, 'A');
});

test('a lone circle keeps letter B when A was deleted', () => {
  const critique = withWheres(mockCritique({ intention: 'quiet light', genre: 'Landscape' }));
  const ok = buildMemberFeedbackPayload({
    circles: [{ n: 'B', x: 0.4, y: 0.3, rx: 0.06, ry: 0.05, label: 'tree' }],
    usefulness: 'quite'
  }, critique);
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.payload.circles.length, 1);
  assert.equal(ok.payload.circles[0].n, 'B');
  assert.equal(ok.payload.circles[0].label, 'tree');
});

test('other members cannot write feedback', () => {
  const auth = { ok: true, memberId: 'pw-q2305-a' };
  assert.equal(canWriteFeedback(auth, { member_id: 'pw-q2305-b' }), false);
  assert.equal(canWriteFeedback(auth, { member_id: 'pw-q2305-a' }), true);
});

test('ellipseFromDrag uses fraction coords', () => {
  const e = ellipseFromDrag({ x: 0.2, y: 0.2 }, { x: 0.4, y: 0.5 });
  assert.ok(Math.abs(e.x - 0.3) < 1e-9);
  assert.ok(e.rx >= 0.03);
});

test('deleteCritiqueAndStorage also deletes member feedback', async () => {
  const deleted = [];
  const sb = {
    storage: {
      from() {
        return {
          async list() { return { data: [] }; },
          async remove() { return {}; }
        };
      }
    },
    from(table) {
      const api = {
        select() { return api; },
        update() { return { eq() { return Promise.resolve({}); } }; },
        delete() {
          return {
            eq(col, val) {
              deleted.push({ table, col, val });
              return Promise.resolve({});
            }
          };
        },
        eq() { return api; },
        maybeSingle: async () => ({ data: null })
      };
      return api;
    }
  };
  await deleteCritiqueAndStorage(sb, 'abc');
  assert.ok(deleted.some((d) => d.table === 'critique_member_feedback' && d.val === 'abc'));
  assert.ok(deleted.some((d) => d.table === 'critique_reviews'));
  assert.ok(deleted.some((d) => d.table === 'critiques' && d.col === 'id'));
});
