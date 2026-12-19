import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  CALIBRATION,
  calibrationLinesBySha1,
  linesFromRows,
  checklistEnabled,
  checklistPrompt,
  shapeAfterChecklist,
  applyChecklistSelection
} = require('../lib/photo-critique/main-issue-checklist.js');
const { shouldSpendCritiqueCredit } = require('../lib/photo-critique/run-critique.js');
const { STEP2_POINTS_MIN } = require('../lib/photo-critique/schema.js');

test('leave-one-out is by working JPEG SHA-1', () => {
  const shirt = CALIBRATION[0].sha1;
  const all = calibrationLinesBySha1(null);
  const left = calibrationLinesBySha1(shirt);
  assert.equal(all.length, 4);
  assert.equal(left.length, 3);
  assert.ok(all.some((l) => /White shirt/.test(l)));
  assert.ok(!left.some((l) => /White shirt/.test(l)));
  const fromTable = linesFromRows(
    CALIBRATION.map((e) => ({
      working_jpeg_sha1: e.sha1,
      checklist_code: e.code,
      score: 3,
      main_issue: e.reason
    })),
    shirt
  );
  assert.equal(fromTable.length, 3);
  assert.ok(!fromTable.some((l) => /White shirt/.test(l)));
});

test('live A1 checklist is gated on the criteria row flag', () => {
  assert.equal(checklistEnabled({ main_issue_checklist: true }), true);
  assert.equal(checklistEnabled({ main_issue_checklist: false }), false);
  assert.equal(checklistEnabled({ version_label: 'v3.7' }), false);
});

test('live step2 minimum stays 2', () => {
  assert.equal(STEP2_POINTS_MIN, 2);
});

test('failed member critiques still do not spend a credit', () => {
  assert.equal(shouldSpendCritiqueCredit('member', 'complete'), true);
  assert.equal(shouldSpendCritiqueCredit('member', 'failed'), false);
  assert.equal(shouldSpendCritiqueCredit('member', 'awaiting_intention'), false);
});

test('shapeAfterChecklist demotes leftover main_issue areas after no-main', () => {
  const data = {
    step4: { headline: 'The shirt is too bright', no_main_issue: false },
    main_issue_stage: 'attention_structure',
    edits: ['Main issue: clone the shirt'],
    judgement_areas: {
      purpose_feeling: { status: 'fine' },
      attention_structure: { status: 'main_issue' },
      relationships: { status: 'fine' },
      review_refinement: { status: 'fine' }
    },
    main_issue_candidates: {
      scores: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      reasons: ['shirt', '', '', '', '', '', '', '', '']
    }
  };
  const out = shapeAfterChecklist(data);
  assert.equal(out.data.step4.no_main_issue, true);
  assert.equal(out.data.main_issue_stage, 'none');
  assert.equal(out.data.judgement_areas.attention_structure.status, 'fine');
  assert.match(out.data.edits[0], /^Refinement:/);
});

test('checklist prompt still carries Alan anchors when lines are passed', () => {
  const prompt = checklistPrompt({ lines: calibrationLinesBySha1(CALIBRATION[0].sha1) });
  assert.match(prompt, /experienced judge/);
  assert.match(prompt, /Stone stripes/);
  assert.doesNotMatch(prompt, /White shirt brighter than the face/);
});

test('applyChecklistSelection is a no-op without candidate scores', () => {
  const data = { step4: { headline: 'A quiet pier', no_main_issue: false } };
  const out = applyChecklistSelection(data);
  assert.equal(out.applied, false);
  assert.equal(out.data, data);
});
