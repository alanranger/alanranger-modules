/**
 * Q1755 — Light & Logic dashboard tile 08 (issue 8) links + catalog.
 * Run: node --test tests/academy-light-logic-issue8-snippet.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const catalog = require(path.join(root, 'lib/academy-applied-rps-catalog.js'));

const JUDGEMENT_PATH = '/blog-on-photography/honest-photography-judgement';
const JUDGEMENT_URL = `https://www.alanranger.com${JUDGEMENT_PATH}`;

const dash = fs.readFileSync(
  path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html'),
  'utf8'
);
const fp = fs.readFileSync(
  path.join(root, 'Squarespace Snippets', 'academy-foundation-page-snippet-v2-sends-bearer-token.html'),
  'utf8'
);

const EXPECTED_LL = [
  ['00', 'https://www.alanranger.com/blog-on-photography/the-history-of-photography'],
  ['01', 'https://www.alanranger.com/blog-on-photography/photography-teaching-has-it-backwards'],
  ['02', 'https://www.alanranger.com/blog-on-photography/youtube-photography-cant-replace-teaching'],
  ['03', 'https://www.alanranger.com/blog-on-photography/simplifying-your-photography-composition'],
  ['04', 'https://www.alanranger.com/blog-on-photography/the-art-of-slow-photography'],
  ['05', 'https://www.alanranger.com/blog-on-photography/what-a-good-photograph-looks-like'],
  ['06', 'https://www.alanranger.com/blog-on-photography/photography-gear-isnt-the-problem'],
  ['07', 'https://www.alanranger.com/blog-on-photography/return-to-your-photography-locations'],
  ['08', JUDGEMENT_URL],
];

test('catalog lists Judgement path (no Community placeholder)', () => {
  const section = catalog.APPLIED_LEARNING_SECTIONS.find((s) => s.label === 'Light & Logic articles');
  assert.ok(section);
  const last = section.items[section.items.length - 1];
  assert.equal(last.path, JUDGEMENT_PATH);
  assert.equal(last.title, 'Judgement');
  assert.notEqual(last.live, false);
});

test('dashboard tiles 00–08 are links; 08 is Judgement', () => {
  for (const [num, href] of EXPECTED_LL) {
    const re = new RegExp(
      `<a href="${href.replace(/\//g, '\\/')}" class="ar-module-cube ar-applied-learning-cube[^"]*"[^>]*>${num}<\\/a>`
    );
    assert.match(dash, re, `tile ${num} link`);
  }
  assert.ok(dash.includes('data-applied-id="light-logic-judgement"'));
  assert.ok(dash.includes('title="Judgement"'));
  assert.ok(!dash.includes('data-applied-id="light-logic-community"'));
});

test('modules map A49 is Judgement (not Community), same URL', () => {
  assert.match(
    fp,
    /<a href="https:\/\/www\.alanranger\.com\/blog-on-photography\/honest-photography-judgement" class="ar-fp-mod-btn"[^>]*data-applied-id="light-logic-judgement"/
  );
  assert.ok(fp.includes('<span class="ar-fp-mod-btn__ttl">Judgement</span>'));
  assert.ok(fp.includes('<span class="ar-fp-mod-btn__tile">A49</span>'));
  assert.ok(fp.includes('"/blog-on-photography/honest-photography-judgement"'));
  assert.ok(!fp.includes('Community — The camera club problem'));
  assert.ok(!fp.includes('<span class="ar-fp-mod-btn__ttl">Community</span>'));
});