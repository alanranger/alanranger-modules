import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  splitSentences,
  bulletsFromBody,
  firstSentenceHeadline,
  segmentsWithColourTestLink,
  COLOUR_TEST_LINK_TEXT,
  COLOUR_TEST_URL
} = require('../lib/photo-critique/critique-text.js');
const { bodyToBullets } = await import('../lib/photo-critique/result-framework.js');

const COLOUR_URL = COLOUR_TEST_URL;

function joinNorm(input) {
  const flat = Array.isArray(input) ? input.join(' ') : String(input);
  return flat.replace(/\s+/g, ' ').trim();
}

test('splitSentences keeps colour-test URL and invitation', () => {
  const text = `If you didn't notice how warm the background is, try the free online colour test: ${COLOUR_URL}. Borrowed light can help.`;
  const parts = splitSentences(text);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].includes(COLOUR_URL));
  assert.ok(parts[1].startsWith('Borrowed'));
  assert.equal(joinNorm(parts), joinNorm(text));
});

test('splitSentences keeps decimals and e.g.', () => {
  const text = 'p95 about 0.79 here. e.g. warmer tones read fine. i.e. not a problem.';
  const parts = splitSentences(text);
  assert.equal(parts.length, 3);
  assert.match(parts[0], /0\.79/);
  assert.match(parts[1], /^e\.g\./i);
  assert.equal(joinNorm(parts), joinNorm(text));
});

test('bulletsFromBody splits numbered refinements', () => {
  const text = '1) Cool the background slightly. 2) Keep the breast warm.';
  const parts = bulletsFromBody(text);
  assert.equal(parts.length, 2);
  assert.match(parts[0], /^1\)/);
  assert.match(parts[1], /^2\)/);
});

test('bodyToBullets does not drop short fragments after URLs', () => {
  const text = `Try the test: ${COLOUR_URL}. Next sentence is important.`;
  const bullets = bodyToBullets(text);
  assert.equal(bullets.length, 2);
  assert.ok(bullets[0].includes('Try the test'));
  assert.ok(bullets[1].includes('Next sentence'));
});

test('firstSentenceHeadline stops at real sentence end inside URL', () => {
  const body = `Warm background noted. Refine edges at ${COLOUR_URL}.`;
  const headline = firstSentenceHeadline(body, 140);
  assert.equal(headline, 'Warm background noted.');
});

test('segmentsWithColourTestLink replaces raw URL', () => {
  const text = `See ${COLOUR_URL} for details.`;
  const segs = segmentsWithColourTestLink(text);
  assert.deepEqual(segs, [
    { type: 'text', value: 'See ' },
    { type: 'link', value: COLOUR_TEST_LINK_TEXT, href: COLOUR_TEST_URL },
    { type: 'text', value: ' for details.' }
  ]);
});