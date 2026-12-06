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
  assert.equal(out.removed[0].against.label, 'Far run of posts');
  assert.equal(out.data.comparison.still_holding.length, 1);
  assert.match(out.data.comparison.still_holding[0], /long beam turns/i);
  assert.equal(out.data.comparison.improved.length, 1);
  assert.equal(out.flags.some((f) => f.feature === 'comparison_contradiction'), true);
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

test('still_holding that restates Step 4 is kept even if a ✓ mentions the same subject', () => {
  const data = {
    step2: {
      points: [
        {
          label: 'Route',
          status: 'ok',
          text: 'The eye enters on the white petals, settles on the green seed pod at the centre and circles out along the bracts.'
        }
      ]
    },
    step4: {
      headline: 'Fine surface detail still looks smoothed: the seed pod and stamens appear waxy, and the upper central petals show almost no veining.',
      body: 'The seed pod and stamens are in focus, but their surfaces look smooth and slightly painted.'
    },
    technique_lines: [
      { status: 'ok', text: 'Flower centre and stamens sharp at normal size' }
    ],
    comparison: {
      improved: [],
      still_holding: [
        'The seed pod, stamens and petals still look smoothed and slightly waxy at close viewing, and the background still shows blotchy patches.'
      ]
    }
  };
  const out = removeComparisonContradictions(data);
  assert.equal(out.removed.length, 0);
  assert.equal(out.data.comparison.still_holding.length, 1);
  assert.match(out.data.comparison.still_holding[0], /waxy/i);
});

test('still_holding matching a ! at least as well as a ✓ is kept', () => {
  const data = {
    step2: {
      points: [
        {
          label: 'Far run of posts',
          status: 'ok',
          text: 'The posts heading to the horizon are now clearly lighter than the foreground posts.'
        },
        {
          label: 'Separation',
          status: 'warn',
          text: 'Posts at the beam-turn still overlap and read as one tangled shape.'
        }
      ]
    },
    step4: {
      headline: 'The sky is too empty at the top.',
      body: 'Add a gull or accept the open space.'
    },
    comparison: {
      improved: [],
      still_holding: [
        'Separation: posts at the beam-turn still overlap, even though the far run of posts is lighter.'
      ]
    }
  };
  const out = removeComparisonContradictions(data);
  assert.equal(out.removed.length, 0);
  assert.equal(out.data.comparison.still_holding.length, 1);
  assert.match(out.data.comparison.still_holding[0], /beam-turn/i);
});

test('two shared nouns without the ✓ label do not drop still_holding', () => {
  const data = {
    step2: {
      points: [
        {
          label: 'Route',
          status: 'ok',
          text: 'The eye settles on the green seed pod at the centre, then travels out along the bracts.'
        }
      ]
    },
    step4: {
      headline: 'The sky is too empty at the top.',
      body: 'Add a gull or accept the open space.'
    },
    comparison: {
      improved: [],
      still_holding: [
        'The seed pod still looks a little dark against the bracts.'
      ]
    }
  };
  const out = removeComparisonContradictions(data);
  assert.equal(out.removed.length, 0);
  assert.equal(out.data.comparison.still_holding.length, 1);
});

test('still_holding drops when it cites the ✓ point label as a phrase', () => {
  const data = structuredClone(d060);
  data.comparison.still_holding = [
    'The far run of posts towards the horizon on the right is still nearly as dark as the foreground posts.'
  ];
  const out = removeComparisonContradictions(data);
  assert.equal(out.removed.length, 1);
  assert.equal(out.removed[0].against.label, 'Far run of posts');
});

test('still_holding that restates a ! stays even if a ✓ mentions the same object', () => {
  const data = {
    step2: {
      points: [
        {
          label: 'Left edge',
          status: 'ok',
          text: 'Cables, rail and the lit tube all leave through the left edge; the left-hand curved arm stops the eye.'
        },
        {
          label: 'Bottom edge',
          status: 'warn',
          text: 'The sunlit tube under the deck runs as a broad pale band, and at normal size it is as bright as the walker\'s coat.'
        }
      ]
    },
    step4: {
      headline: 'This file shows a walker on a footbridge, not the eye poster.',
      body: 'Picture and intention don\'t match.'
    },
    comparison: {
      improved: [],
      still_holding: [
        'On its own terms, the lit tube under the deck is as bright as the walker\'s coat, and a cable crosses his face.'
      ]
    }
  };
  const out = removeComparisonContradictions(data);
  assert.equal(out.removed.length, 0);
  assert.equal(out.data.comparison.still_holding.length, 1);
  assert.match(out.data.comparison.still_holding[0], /lit tube/i);
});

test('improved with only three shared nouns and no ! label is kept and flagged uncertain', () => {
  const data = {
    step2: { points: [] },
    step4: {
      headline: 'Fine surface detail still looks smoothed.',
      body: 'The seed pod appears waxy.'
    },
    technique_lines: [
      { status: 'warn', text: 'Brightest upper petals have lost their vein texture' },
      { status: 'ok', text: 'Full tonal range from deep shadow to clean white' }
    ],
    comparison: {
      improved: [
        'The brightest upper petals are now close to clipping only in tiny spots, not large blank white areas.'
      ],
      still_holding: []
    }
  };
  const out = removeComparisonContradictions(data);
  assert.equal(out.removed.length, 0);
  assert.equal(out.data.comparison.improved.length, 1);
  assert.equal(out.flags.some((f) => f.feature === 'comparison_contradiction_uncertain'), true);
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
