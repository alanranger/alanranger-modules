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

function lightLogicCubeHrefs(html) {
  const rowStart = html.indexOf('data-applied-id="light-logic-history-of-photography"');
  assert.ok(rowStart > 0, 'Light & Logic tile 00 missing');
  const slice = html.slice(rowStart, rowStart + 3500);
  const hrefs = [...slice.matchAll(/<a href="(https:\/\/www\.alanranger\.com\/blog-on-photography\/[^"]+)"[^>]*class="ar-module-cube ar-applied-learning-cube[^"]*"[^>]*>(\d{2})<\/a>/g)];
  return hrefs.map((m) => ({ num: m[2], href: m[1] }));
}

test('catalog lists Judgement path (no Community placeholder)', () => {
  const section = catalog.APPLIED_LEARNING_SECTIONS.find((s) => s.label === 'Light & Logic articles');
  assert.ok(section);
  const last = section.items[section.items.length - 1];
  assert.equal(last.path, JUDGEMENT_PATH);
  assert.equal(last.title, 'Judgement');
  assert.notEqual(last.live, false);
});

test('dashboard tiles 00–08 are links; 08 is Judgement', () => {
  const cubes = lightLogicCubeHrefs(dash);
  assert.equal(cubes.length, 9);
  for (let i = 0; i <= 8; i++) {
    const num = String(i).padStart(2, '0');
    const cube = cubes.find((c) => c.num === num);
    assert.ok(cube, `tile ${num} missing link`);
  }
  const eight = cubes.find((c) => c.num === '08');
  assert.equal(eight.href, JUDGEMENT_URL);
  assert.ok(!dash.includes('data-applied-placeholder="true" data-applied-id="light-logic-community"'));
  assert.ok(dash.includes('data-applied-id="light-logic-judgement"'));
  assert.ok(dash.includes('title="Judgement"'));
});