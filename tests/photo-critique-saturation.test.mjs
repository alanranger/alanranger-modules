import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { measureBuffer } = require('../lib/photo-critique/measure.js');
const { collectNumbersInText } = require('../lib/photo-critique/schema.js');

async function solid(r, g, b) {
  return sharp({
    create: { width: 48, height: 48, channels: 3, background: { r, g, b } }
  }).png().toBuffer();
}

test('grey image saturation is ~0', async () => {
  const m = await measureBuffer(await solid(128, 128, 128));
  assert.ok(m.saturation);
  assert.ok(m.saturation.mean <= 0.02);
  assert.ok(m.saturation.p95 <= 0.02);
  assert.equal(m.saturation.pct_high, 0);
});

test('pure colour image saturation is high', async () => {
  const m = await measureBuffer(await solid(255, 0, 0));
  assert.ok(m.saturation.mean >= 0.95);
  assert.ok(m.saturation.p95 >= 0.95);
  assert.ok(m.saturation.pct_high >= 95);
  assert.equal(m.saturation.hue_bands[0].hue, 'red');
});

test('saturation measurements reach the prompt payload JSON', async () => {
  const m = await measureBuffer(await solid(255, 0, 0));
  const payload = `Measurements:\n${JSON.stringify(m)}`;
  assert.match(payload, /"saturation"/);
  assert.match(payload, /"grid_3x3"/);
  assert.match(payload, /"hue_bands"/);
  assert.match(payload, /"pct_high"/);
});

test('member-facing text rejects raw sat numbers, not the word saturation', () => {
  const bad = collectNumbersInText({
    technique_lines: [{ text: 'mean_sat 0.91 on the fox fur', detail: '' }]
  });
  assert.ok(bad.some((h) => h.field === 'technique_lines[0].text'));
  const ok = collectNumbersInText({
    technique_lines: [{
      text: 'Fur looks unnaturally saturated',
      detail: 'mean_sat 0.91 p95_sat 0.98 pct_high 22'
    }]
  });
  assert.equal(ok.length, 0);
});
