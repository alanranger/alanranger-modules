import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { removeComparisonContradictions } = require('../lib/photo-critique/v26-backstops.js');
const { comparisonInstruction } = require('../lib/photo-critique/claude-call.js');

/** Slice of live re-edit d06022d9 — comparison vs Step 2/3. */
const d060 = {
  step2: {
    points: [
      {
        label: 'Separation',
        status: 'warn',
        text: 'At the right-hand end of the long horizontal beam, about 40% across, two or three posts in front of and behind the beam still touch and overlap, so the turn of the zig-zag reads as one tangled shape rather than separate posts stepping back.'
      },
      {
        label: 'Far run of posts',
        status: 'ok',
        text: 'The posts heading to the horizon on the right are now clearly lighter than the foreground posts, so the zig-zag steps back into the haze as it recedes.'
      }
    ]
  },
  step3: {
    points: [
      {
        text: 'The far run of posts on the right has been lifted lighter than the foreground, so each row steps back in tone and the haze is now felt in depth, not just in the sky (depth).'
      }
    ]
  },
  step4: {
    headline: 'The posts where the long beam turns, about 40% across, still overlap at similar tones, so the zig-zag\'s turn reads as one knot.',
    body: 'Main issue (confusion, now reduced): posts in front of and behind the beam still overlap.'
  },
  technique_lines: [
    { status: 'ok', text: 'Posts and wood texture sharp at 100%', detail: '' }
  ],
  edits: ['Main issue: lift the rear posts where they cross the beam.'],
  comparison: {
    improved: [
      'The rear posts in the middle cluster look slightly lighter, so the knot where the zig-zag turns is a little easier to read.'
    ],
    still_holding: [
      'Where the long beam turns, about 40% across, the posts in front and behind are still close in tone and read as one dark knot.',
      'The far run of posts towards the horizon on the right is still nearly as dark as the foreground posts, so the haze adds less depth than it could.'
    ],
    next_step: 'Lift the rear posts again only where they cross the beam.',
    parent_issue_status: 'partly',
    parent_issue_summary: 'Overlapping dark posts at the beam\'s turn merge into one heavy, confusing block.',
    edits_tried: 2,
    edits_total: 3
  }
};

test('d06022d9: still_holding far-run bullet is dropped; beam-turn bullet stays', () => {
  const out = removeComparisonContradictions(structuredClone(d060));
  assert.equal(out.removed.length, 1);
  assert.equal(out.removed[0].list, 'still_holding');
  assert.match(out.removed[0].text, /far run of posts/i);
  assert.equal(out.data.comparison.still_holding.length, 1);
  assert.match(out.data.comparison.still_holding[0], /long beam turns/i);
  assert.equal(out.data.comparison.improved.length, 1);
  assert.equal(out.flags[0].feature, 'comparison_contradiction');
});

test('improved that matches a ! point is dropped; no invented replacement', () => {
  const data = structuredClone(d060);
  data.comparison.improved.push(
    'The overlapping posts at the beam still touch, so the turn is still a tangle.'
  );
  const out = removeComparisonContradictions(data);
  const improvedDrops = out.removed.filter((r) => r.list === 'improved');
  assert.equal(improvedDrops.length, 1);
  assert.match(improvedDrops[0].text, /still touch|tangle/i);
  assert.equal(out.data.comparison.improved.length, 1);
  assert.match(out.data.comparison.improved[0], /rear posts in the middle cluster/i);
});

test('comparison prompt includes Step 2 and Step 3 points and the authority rule', () => {
  const prompt = comparisonInstruction(
    { main_issue: 'overlapping posts', edits: ['lift rear posts'] },
    d060
  );
  assert.match(prompt, /This version Step 2 points:/);
  assert.match(prompt, /Far run of posts/);
  assert.match(prompt, /This version Step 3 points:/);
  assert.match(prompt, /lifted lighter than the foreground/);
  assert.match(prompt, /This version Step 4 headline:/);
  assert.match(prompt, /full resolution and is the authority/);
  assert.match(prompt, /Never call something 'still holding' that the critique marks/);
});
