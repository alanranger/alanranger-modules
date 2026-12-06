import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  softenMovementBlur,
  mainIssueEditOk,
  isMovementBlurLine,
  applyNoMainIssue,
  hasBangFinding
} = require('../lib/photo-critique/v26-backstops.js');
const { becauseCitesDistinctive } = require('../lib/photo-critique/consistency.js');
const { normalizeAndFixStageVerdicts } = require('../lib/photo-critique/schema.js');
const { runConsistencyPass } = require('../lib/photo-critique/consistency.js');
const {
  STEPS_SYSTEM,
  FRAMEWORK_SYSTEM,
  META_SYSTEM,
  MOVEMENT_BLUR_RULE,
  MAIN_ISSUE_EDIT_RULE,
  NO_MAIN_ISSUE_RULE
} = require('../lib/photo-critique/claude-call.js');

const LONG_INTENTION =
  'i liked the hazy feel with the ling exposure heloing to reduce the sea suraface testure';

function birdWarnData(status = 'warn') {
  return {
    step2: {
      points: [{
        label: 'Moving subject',
        text: 'The dark bird on the post at the top of the sloping beam shows movement blur from the long exposure. Accept it or clone it out.',
        status: 'ok'
      }]
    },
    step4: {
      headline: 'The overlapping posts in the middle cluster merge into one dark knot.'
    },
    technique_lines: [
      { status: 'ok', text: 'Posts and gulls look sharp at this size', detail: '' },
      {
        status,
        text: 'Dark bird on beam-top post shows movement blur',
        detail: 'Bird ghosted during the long exposure'
      }
    ],
    stage_verdicts: {
      see: { verdict: 'partly', because: 'the middle cluster overlaps into one knot.' },
      feel: { verdict: 'clear', because: 'the haze carries the stillness.' },
      technique: {
        verdict: status === 'warn' ? 'borderline' : 'sound',
        because: status === 'warn'
          ? 'the dark bird on the post at the top of the sloping beam shows movement blur from the long exposure.'
          : 'posts are sharp and the sky suits the haze.'
      }
    },
    edits: [
      'Main issue: brush the rear posts in the middle cluster with +0.3 exposure so they recede.'
    ]
  };
}

function replay(data, ctx) {
  const blur = softenMovementBlur(structuredClone(data), ctx);
  const stage = normalizeAndFixStageVerdicts(blur.data);
  const cons = runConsistencyPass(stage.data);
  return {
    blurFixes: blur.fixes,
    data: cons.data,
    stageFixes: stage.fixes,
    becauseFixes: cons.because_fixes
  };
}

test('prompts carry movement-blur and main-issue edit rules', () => {
  assert.match(STEPS_SYSTEM, /Moving subject/);
  assert.match(STEPS_SYSTEM, /accept-or-clone/);
  assert.ok(FRAMEWORK_SYSTEM.includes(MOVEMENT_BLUR_RULE));
  assert.ok(FRAMEWORK_SYSTEM.includes(MAIN_ISSUE_EDIT_RULE));
  assert.ok(FRAMEWORK_SYSTEM.includes(NO_MAIN_ISSUE_RULE));
  assert.ok(META_SYSTEM.includes(MOVEMENT_BLUR_RULE));
  assert.ok(META_SYSTEM.includes(MAIN_ISSUE_EDIT_RULE));
  assert.ok(META_SYSTEM.includes(NO_MAIN_ISSUE_RULE));
  assert.ok(STEPS_SYSTEM.includes(NO_MAIN_ISSUE_RULE));
});

test('isMovementBlurLine catches smudge / ghost / motion-blurred', () => {
  assert.equal(isMovementBlurLine({ text: 'Gull on right-hand post is a blurred smudge' }), true);
  assert.equal(isMovementBlurLine({ text: 'Cormorant ghosted by the long exposure; deliberate?' }), true);
  assert.equal(isMovementBlurLine({ text: 'Dark bird on right post is motion-blurred' }), true);
  assert.equal(isMovementBlurLine({ text: 'True black anchor in the posts' }), false);
});

test('movement blur warn + long exposure → unknown; TECHNIQUE sound; because repaired; Step 2 kept', () => {
  const before = birdWarnData('warn');
  const moving = before.step2.points[0];
  const out = replay(before, { intention: LONG_INTENTION });
  const bird = out.data.technique_lines.find((l) => /movement blur/i.test(l.text));
  assert.equal(bird.status, 'unknown');
  assert.equal(out.blurFixes.length, 1);
  assert.equal(out.data.stage_verdicts.technique.verdict, 'sound');
  assert.doesNotMatch(out.data.stage_verdicts.technique.because, /bird/i);
  assert.equal(out.data.step2.points[0].status, 'ok');
  assert.equal(out.data.step2.points[0].text, moving.text);
});

test('movement blur stays warn when intention needs that subject sharp', () => {
  const out = replay(birdWarnData('warn'), {
    intention: "I need the bird's sharp eye as the still centre of the frame"
  });
  const bird = out.data.technique_lines.find((l) => /movement blur/i.test(l.text));
  assert.equal(bird.status, 'warn');
  assert.equal(out.blurFixes.length, 0);
  assert.equal(out.data.stage_verdicts.technique.verdict, 'borderline');
});

test('movement blur stays warn without long-exposure evidence', () => {
  const data = birdWarnData('warn');
  data.technique_lines[1].detail = 'Bird is soft';
  data.step2.points[0].text = 'The dark bird on the post is soft.';
  const out = replay(data, { intention: 'a sharp portrait of a kestrel' });
  const bird = out.data.technique_lines.find((l) => /movement blur/i.test(l.text));
  assert.equal(bird.status, 'warn');
  assert.equal(out.blurFixes.length, 0);
});

test('already-unknown movement blur is left alone', () => {
  const out = replay(birdWarnData('unknown'), { intention: LONG_INTENTION });
  assert.equal(out.blurFixes.length, 0);
  const bird = out.data.technique_lines.find((l) => /movement blur/i.test(l.text));
  assert.equal(bird.status, 'unknown');
});

test('mainIssueEditOk requires Main issue: prefix and headline overlap', () => {
  const ok = birdWarnData();
  assert.equal(mainIssueEditOk(ok), true);

  const noPrefix = structuredClone(ok);
  noPrefix.edits[0] = 'Lift the white gulls (main issue): a small brush on each gull.';
  noPrefix.step4.headline = 'The pale gulls barely separate from the pale sea.';
  assert.equal(mainIssueEditOk(noPrefix), false);

  const miss = structuredClone(ok);
  miss.edits[0] = 'Melt the horizon: add a wide, soft graduated filter over the band.';
  assert.equal(mainIssueEditOk(miss), false);

  const prefixedMiss = structuredClone(ok);
  prefixedMiss.edits[0] = 'Main issue: Melt the horizon with a graduated filter.';
  assert.equal(mainIssueEditOk(prefixedMiss), false);
});

test('becauseCitesDistinctive still allows substring (other callers unchanged)', () => {
  assert.equal(becauseCitesDistinctive('bring back the veins', new Set(['ring'])), true);
  assert.equal(becauseCitesDistinctive('they block part of the square', new Set(['square'])), true);
});

test('mainIssueEditOk rejects ring-in-bring substring trap', () => {
  const data = {
    diagnosis_type: 'imbalance',
    main_issue_stage: 'technique',
    step4: {
      headline: 'The ring of bracts is squeezed against the top and bottom edges, so the radial symmetry feels cramped in the landscape frame.'
    },
    edits: [
      'Main issue: with a brush over the upper and right-hand petals, lower Highlights about −30 and Whites about −15, then add a little Texture (+10) to bring back the veins.'
    ]
  };
  assert.equal(mainIssueEditOk(data), false);
});

test('mainIssueEditOk rejects a single generic word (square)', () => {
  const data = {
    diagnosis_type: 'competition',
    main_issue_stage: 'see',
    step4: {
      headline: 'The warm, busy rooftops across the top third outshine the grey square, pulling the eye away from the symmetry you want seen.'
    },
    edits: [
      'Main issue: brush over the statue row in the bottom quarter. Use −0.3 exposure so the stone recedes. They physically block part of the square, so editing only reduces their pull.'
    ]
  };
  assert.equal(mainIssueEditOk(data), false);
});

test('mainIssueEditOk rejects a composition main issue with a tonal edit', () => {
  const data = {
    diagnosis_type: 'imbalance',
    main_issue_stage: 'see',
    step4: {
      headline: 'The ring of bracts is squeezed against the top and bottom edges, so the radial symmetry feels cramped.'
    },
    edits: [
      'Main issue: brush the bract ring with −30 Highlights so the veins return.'
    ]
  };
  assert.equal(mainIssueEditOk(data), false);
});

test('mainIssueEditOk passes crop language for a cramped headline', () => {
  const data = {
    diagnosis_type: 'imbalance',
    main_issue_stage: 'see',
    step4: {
      headline: 'The ring of bracts is squeezed against the top and bottom edges, so the radial symmetry feels cramped.'
    },
    edits: [
      'Main issue: extend the green background at the top and bottom so the ring of bracts has equal space; the real fix is stepping back or a square format.'
    ]
  };
  assert.equal(mainIssueEditOk(data), true);
});

test('mainIssueEditOk matches hyphenated middle-left to middle posts', () => {
  const data = {
    diagnosis_type: 'competition',
    main_issue_stage: 'see',
    step4: {
      headline: 'The overlapping posts and horizontal beam in the middle-left merge into one dark block.'
    },
    edits: [
      'Main issue: brush over the rear posts in the middle cluster with about +0.3 exposure so they fade back.'
    ]
  };
  assert.equal(mainIssueEditOk(data), true);
});

test('applyNoMainIssue forces the main-issue path when a Step 2 or Technique point is !', () => {
  const data = {
    step2: { points: [{ label: 'Left edge', text: 'Wingtip cramped', status: 'warn' }] },
    technique_lines: [{ status: 'ok', text: 'Focus is fine' }],
    step4: { no_main_issue: true, headline: 'No main issue: refinements only', body: 'tiny crop' },
    edits: ['Refinement: add a few millimetres on the left.'],
    main_issue_stage: 'none'
  };
  assert.equal(hasBangFinding(data), true);
  const out = applyNoMainIssue(data);
  assert.equal(out.forcedMain, true);
  assert.equal(out.noMainIssue, false);
  assert.equal(out.data.step4.no_main_issue, false);
});

test('applyNoMainIssue keeps refinements and skips mainIssueEditOk when there is no !', () => {
  const data = {
    step2: { points: [{ label: 'Route', text: 'Eye finds the owl', status: 'ok' }] },
    technique_lines: [{ status: 'ok', text: 'Focus is fine' }],
    step4: { no_main_issue: true, headline: 'x', body: 'Optional: a millimetre more sky.' },
    edits: ['Crop a whisker off the left edge.'],
    main_issue_stage: 'see'
  };
  const out = applyNoMainIssue(data);
  assert.equal(out.forcedMain, false);
  assert.equal(out.noMainIssue, true);
  assert.equal(out.data.step4.headline, 'No main issue: refinements only');
  assert.equal(out.data.main_issue_stage, 'none');
  assert.match(out.data.edits[0], /^Refinement:/i);
  assert.equal(mainIssueEditOk(out.data), false);
  assert.equal(out.noMainIssue || mainIssueEditOk(out.data), true);
});

test('mainIssueEditOk passes a tonal edit that names the bright pool', () => {
  const data = {
    diagnosis_type: 'imbalance',
    main_issue_stage: 'see',
    step4: {
      headline: 'The bright, featureless plunge pool across the bottom third is the heaviest area, so the eye stalls there before climbing the cascade.'
    },
    edits: [
      'Main issue: add a graduated filter from the bottom edge up to about a third of the frame, pulling Highlights and Whites down so the foam steps back.'
    ]
  };
  assert.equal(mainIssueEditOk(data), true);
});
