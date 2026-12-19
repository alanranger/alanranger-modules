import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  ORDER,
  pickWinner,
  applyChecklistSelection,
  calibrationLines,
  checklistPrompt
} = require('../lib/photo-critique/main-issue-checklist.js');
const {
  critiqueAStepsSchema,
  CRITIQUE_A_STEPS_SCHEMA,
  COMPARISON_SCHEMA,
  schemaJsonBytes
} = require('../lib/photo-critique/claude-call.js');

function scores(map) {
  const out = {};
  for (const k of ORDER) out[k] = { score: map[k] || 0, reason: k };
  return out;
}

test('member A1 schema has no candidate block', () => {
  const live = critiqueAStepsSchema(null);
  assert.equal(JSON.stringify(live), JSON.stringify(CRITIQUE_A_STEPS_SCHEMA));
  assert.equal(live.properties.main_issue_candidates, undefined);
});

test('rules-test A1 schema includes all nine families and stays under failed comparison size', () => {
  const failed = schemaJsonBytes({
    type: 'object',
    additionalProperties: false,
    required: [...CRITIQUE_A_STEPS_SCHEMA.required, 'comparison'],
    properties: { ...CRITIQUE_A_STEPS_SCHEMA.properties, comparison: COMPARISON_SCHEMA }
  });
  const list = critiqueAStepsSchema(null, { checklist: true });
  assert.deepEqual(list.required.filter((k) => k === 'main_issue_candidates'), ['main_issue_candidates']);
  assert.deepEqual(list.properties.main_issue_candidates.required, ['scores', 'reasons']);
  assert.ok(schemaJsonBytes(list) < failed, `${schemaJsonBytes(list)} must stay below ${failed}`);
});

test('tie-break keeps the first score-3 in See → Feel → Technique order', () => {
  const pick = pickWinner(scores({ S4: 3, S1: 3, T1: 3 }));
  assert.equal(pick.code, 'S1');
  assert.equal(pick.noMain, false);
});

test('no score-3 is refinements-only, score-2s in list order', () => {
  const pick = pickWinner(scores({ T2: 2, S2: 2, F1: 1 }));
  assert.equal(pick.noMain, true);
  assert.equal(pick.code, null);
  assert.deepEqual(pick.refinements, ['S2', 'T2']);
});

test('headline is forced when it does not match the selected candidate', () => {
  const data = {
    step4: { headline: 'No main issue: refinements only', no_main_issue: true },
    main_issue_candidates: scores({ S1: 3 })
  };
  data.main_issue_candidates.S1.reason = 'White shirt brighter than the face';
  const out = applyChecklistSelection(data);
  assert.equal(out.enforced, true);
  assert.equal(out.selected, 'S1');
  assert.equal(out.data.step4.no_main_issue, false);
  assert.match(out.data.step4.headline, /White shirt/);
});

test('no score-3 forces the no-main headline', () => {
  const data = {
    step4: { headline: 'The shirt is too bright', no_main_issue: false },
    main_issue_candidates: scores({ S1: 2 })
  };
  const out = applyChecklistSelection(data);
  assert.equal(out.enforced, true);
  assert.equal(out.data.step4.no_main_issue, true);
  assert.equal(out.data.step4.headline, 'No main issue: refinements only');
});

test('leave-one-out drops the photo being scored from Alan calibration', () => {
  const shirt = 'c867c3d3-69f0-4056-9e97-fa759f9e7f03';
  const all = calibrationLines(null);
  const left = calibrationLines(shirt);
  assert.equal(all.length, 4);
  assert.equal(left.length, 3);
  assert.ok(all.some((l) => /White shirt/.test(l)));
  assert.ok(!left.some((l) => /White shirt/.test(l)));
  const prompt = checklistPrompt(shirt);
  assert.match(prompt, /experienced judge/);
  assert.match(prompt, /Stone stripes/);
  assert.doesNotMatch(prompt, /White shirt brighter than the face/);
});

test('demoteMainAreas clears leftover main_issue after a no-main pick', () => {
  const { demoteMainAreas } = require('../lib/photo-critique/v26-backstops.js');
  const ja = demoteMainAreas({
    purpose_feeling: { status: 'fine' },
    attention_structure: { status: 'main_issue' },
    relationships: { status: 'fine' },
    review_refinement: { status: 'fine' }
  });
  assert.equal(ja.attention_structure.status, 'fine');
});
