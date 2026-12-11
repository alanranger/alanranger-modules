import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const { makeDisplayCopy, DISPLAY_LONG_EDGE } = require('../lib/photo-critique/storage.js');

test('display copy keeps 4000 px long edge from a larger working file', async () => {
  const working = await sharp({
    create: { width: 4800, height: 3200, channels: 3, background: { r: 30, g: 40, b: 30 } }
  }).jpeg().toBuffer();
  const made = await makeDisplayCopy(working);
  assert.equal(DISPLAY_LONG_EDGE, 4000);
  assert.equal(made.width, 4000);
  assert.ok(made.height >= 2666 && made.height <= 2667);
  assert.ok(made.bytes > 20_000);
});

test('display copy does not enlarge a small working file', async () => {
  const working = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 20, g: 20, b: 20 } }
  }).jpeg().toBuffer();
  const made = await makeDisplayCopy(working);
  assert.equal(made.width, 800);
  assert.equal(made.height, 600);
});
