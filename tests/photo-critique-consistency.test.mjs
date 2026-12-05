import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { runConsistencyPass, rewriteBecause } = require('../lib/photo-critique/consistency.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(
  fs.readFileSync(path.join(root, 'tests/fixtures/FIXTURE-pier-f789cb91-checker-misses.json'), 'utf8')
);

test('fixture pier: SEE because is a whole natural sentence; bird flag; TECHNIQUE kept', () => {
  const beforeTech = fixture.stage_verdicts.technique.because;
  const out = runConsistencyPass(structuredClone(fixture));
  assert.equal(out.because_fixes.length, 1);
  assert.equal(out.because_fixes[0].stage, 'see');
  const because = out.data.stage_verdicts.see.because;
  assert.equal(
    because,
    'the five nearest posts sit on roughly one horizontal band across the lower middle, so the rhythm starts side to side before it starts going out.'
  );
  assert.doesNotMatch(because, /^[A-Z]/);
  assert.doesNotMatch(because, /Alignment:/i);
  assert.equal(out.data.stage_verdicts.technique.because, beforeTech);
  const bird = out.consistency_flags.find((f) => f.feature === 'subject_conflict' && f.subject === 'bird');
  assert.ok(bird, 'expected subject_conflict on bird');
});

test('rewriteBecause joins two warn texts without labels', () => {
  const out = rewriteBecause([
    { text: 'The bright right edge pulls harder than the subject.' },
    { text: 'A pale stem sits behind the head.' }
  ]);
  assert.equal(
    out,
    'the bright right edge pulls harder than the subject, and a pale stem sits behind the head.'
  );
});

test('rewriteBecause keeps a single long warn sentence whole (up to ~45 words)', () => {
  const long = 'The five nearest posts sit on roughly one horizontal band across the lower middle, so the rhythm starts side to side before it starts going out into the mist beyond the last visible post on the right.';
  const out = rewriteBecause([{ text: long }]);
  assert.match(out, /side to side/);
  assert.doesNotMatch(out, /side to\.$/);
  assert.ok(out.split(/\s+/).length <= 45);
});
