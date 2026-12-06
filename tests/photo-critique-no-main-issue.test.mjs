import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyNoMainIssue, mainIssueEditOk, repairMainIssueShape, ensureMainIssueEdit } = require('../lib/photo-critique/v26-backstops.js');
const { validateCritique, mockCritique } = require('../lib/photo-critique/schema.js');
const { buildMarkers } = require('../lib/photo-critique/markers.js');
const {
  comparisonInstruction,
  schemaJsonBytes,
  critiqueAStepsSchema,
  critiqueBSchema,
  COMPARISON_SCHEMA
} = require('../lib/photo-critique/claude-call.js');

function strongPhoto(extra = {}) {
  const mock = mockCritique({ intention: 'an owl in flight', genre: 'Wildlife' });
  mock.step2.points = mock.step2.points.map((p) => ({ ...p, status: 'ok' }));
  mock.technique_lines = mock.technique_lines.map((l) => ({ ...l, status: 'ok' }));
  mock.stage_verdicts = {
    see: { verdict: 'clear', because: 'The owl sits cleanly in the frame.' },
    feel: { verdict: 'clear', because: 'The flight pose carries the intention.' },
    technique: { verdict: 'sound', because: 'Focus and tone hold at viewing size.' }
  };
  mock.main_issue_stage = 'none';
  mock.step4 = {
    ...mock.step4,
    no_main_issue: true,
    headline: 'No main issue: refinements only',
    body: 'Optional: a millimetre more sky above the wingtips.',
    where: { x: 40, y: 40 }
  };
  mock.edits = ['Refinement: add a few millimetres of sky above both wingtips.'];
  mock.judgement_areas = {
    purpose_feeling: { status: 'strength', answer: 'The flight pose carries the mood.', steps: [3] },
    attention_structure: { status: 'fine', answer: 'The owl holds the eye.', steps: [4] },
    relationships: { status: 'strength', answer: 'Wings and background sit together.', steps: [3] },
    review_refinement: { status: 'fine', answer: 'Only optional refinements remain.', steps: [5] }
  };
  return { ...mock, ...extra };
}

test('validateCritique accepts zero main_issue areas when no_main_issue is true', () => {
  const data = strongPhoto();
  assert.equal(validateCritique(data), null);
});

test('validateCritique still requires one main_issue when no_main_issue is false', () => {
  const data = strongPhoto();
  data.step4.no_main_issue = false;
  data.main_issue_stage = 'see';
  assert.match(String(validateCritique(data)), /judgement_areas/);
});

test('applyNoMainIssue then skip regen: mainIssueEditOk is not required', () => {
  const nmi = applyNoMainIssue(strongPhoto());
  assert.equal(nmi.noMainIssue, true);
  assert.equal(mainIssueEditOk(nmi.data), false);
  const wouldRegen = !nmi.noMainIssue && !mainIssueEditOk(nmi.data);
  assert.equal(wouldRegen, false);
});

test('forced-off with 0 main areas repairs to a valid critique', () => {
  const data = strongPhoto();
  data.step2.points[0] = { label: 'Damselflies', text: 'Only one damselfly is sharp.', status: 'warn' };
  const nmi = applyNoMainIssue(data);
  assert.equal(nmi.forcedMain, true);
  assert.equal(nmi.repairedLocally, true);
  assert.equal(nmi.data.step4.no_main_issue, false);
  assert.equal(nmi.data.step4.headline, 'Only one damselfly is sharp.');
  const mains = Object.values(nmi.data.judgement_areas).filter((a) => a.status === 'main_issue');
  assert.equal(mains.length, 1);
  const local = ensureMainIssueEdit(nmi.data);
  assert.equal(validateCritique(local.data), null);
  assert.match(local.data.edits[0], /^Main issue:/i);
});

test('regen failure still passes after local edit repair', () => {
  const data = strongPhoto();
  data.step4.no_main_issue = false;
  data.main_issue_stage = 'none';
  data.judgement_areas.attention_structure.status = 'fine';
  data.edits = ['Refinement: darken the pale stem.'];
  const shape = repairMainIssueShape(data);
  const local = ensureMainIssueEdit(shape.data);
  assert.equal(local.repaired, true);
  assert.equal(validateCritique(local.data), null);
  assert.match(local.data.edits[0], /^Main issue:/i);
});

test('no_main_issue=false with 0 or 2 main areas is repaired', () => {
  const zero = strongPhoto();
  zero.step4.no_main_issue = false;
  zero.main_issue_stage = 'see';
  zero.judgement_areas.attention_structure.status = 'fine';
  assert.match(String(validateCritique(zero)), /judgement_areas/);
  const zeroFix = repairMainIssueShape(zero);
  assert.equal(zeroFix.repaired, true);
  assert.equal(validateCritique(zeroFix.data), null);

  const two = strongPhoto();
  two.step4.no_main_issue = false;
  two.judgement_areas.purpose_feeling.status = 'main_issue';
  two.judgement_areas.attention_structure.status = 'main_issue';
  assert.match(String(validateCritique(two)), /judgement_areas/);
  const twoFix = repairMainIssueShape(two);
  const mains = Object.values(twoFix.data.judgement_areas).filter((a) => a.status === 'main_issue');
  assert.equal(mains.length, 1);
  assert.equal(validateCritique(twoFix.data), null);
});

test('true no-main-issue critique with no ! is unchanged', () => {
  const data = strongPhoto();
  const before = JSON.stringify(data);
  const nmi = applyNoMainIssue(data);
  assert.equal(nmi.noMainIssue, true);
  assert.equal(nmi.forcedMain, false);
  assert.equal(nmi.repairedLocally, false);
  assert.equal(nmi.data.step4.headline, 'No main issue: refinements only');
  assert.equal(nmi.data.main_issue_stage, 'none');
  assert.equal(validateCritique(nmi.data), null);
  assert.equal(JSON.stringify(data), before);
});

test('buildMarkers skips the Step 4 main marker when no_main_issue', () => {
  const withMain = buildMarkers({
    step4: { headline: 'Main', where: { x: 40, y: 40 } },
    step2: { points: [] },
    technique_lines: []
  });
  assert.ok(withMain.byKey['step4:0']);
  const none = buildMarkers(strongPhoto());
  assert.equal(none.byKey['step4:0'], undefined);
  assert.equal(none.markers.some((m) => m.kind === 'main'), false);
});

test('comparisonInstruction uses No main issue / fixed when the parent had none', () => {
  const text = comparisonInstruction(
    { parent_no_main_issue: true, main_issue: 'No main issue', edits: ['Refinement: add sky.'] },
    strongPhoto()
  );
  assert.match(text, /No main issue/);
  assert.match(text, /parent_issue_status must be fixed/);
});

test('schema JSON bytes stay under the failed nested-comparison size', () => {
  const a1 = schemaJsonBytes(critiqueAStepsSchema(null));
  const b = schemaJsonBytes(critiqueBSchema(null));
  const cmp = schemaJsonBytes(COMPARISON_SCHEMA);
  assert.ok(a1 < 8000, `A1 ${a1}`);
  assert.ok(b < 8000, `B ${b}`);
  assert.ok(cmp < 800, `comparison ${cmp}`);
  console.log(JSON.stringify({ A1: a1, B: b, comparison: cmp }));
});

test('step4PanelChrome is green #22c55e with no MAIN ISSUE tag', async () => {
  const { step4PanelChrome, STATUS } = await import('../lib/photo-critique/result-framework.js');
  const chrome = step4PanelChrome(strongPhoto());
  assert.equal(chrome.noMainIssue, true);
  assert.equal(chrome.border, STATUS.ok);
  assert.equal(chrome.border, '#22c55e');
  assert.equal(chrome.tag, 'Refinements');
  assert.equal(chrome.title, 'No main issue: refinements only');
  const main = step4PanelChrome(mockCritique({ intention: 'x' }));
  assert.equal(main.noMainIssue, false);
  assert.equal(main.tag, 'Main issue');
  assert.equal(main.border, STATUS.main);
});
