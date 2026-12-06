import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  softenMovementBlur,
  mainIssueEditOk,
  isMovementBlurLine
} = require('../lib/photo-critique/v26-backstops.js');
const { normalizeAndFixStageVerdicts } = require('../lib/photo-critique/schema.js');
const { runConsistencyPass } = require('../lib/photo-critique/consistency.js');
const {
  STEPS_SYSTEM,
  FRAMEWORK_SYSTEM,
  META_SYSTEM,
  MOVEMENT_BLUR_RULE,
  MAIN_ISSUE_EDIT_RULE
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
  assert.ok(META_SYSTEM.includes(MOVEMENT_BLUR_RULE));
  assert.ok(META_SYSTEM.includes(MAIN_ISSUE_EDIT_RULE));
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
