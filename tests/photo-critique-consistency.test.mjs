import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { runConsistencyPass } = require('../lib/photo-critique/consistency.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(
  fs.readFileSync(path.join(root, 'tests/fixtures/FIXTURE-pier-f789cb91-checker-misses.json'), 'utf8')
);

test('fixture pier: SEE because repaired; bird subject_conflict; TECHNIQUE because kept', () => {
  const beforeTech = fixture.stage_verdicts.technique.because;
  const out = runConsistencyPass(fixture);
  assert.equal(out.because_fixes.length, 1);
  assert.equal(out.because_fixes[0].stage, 'see');
  assert.match(out.data.stage_verdicts.see.because, /alignment|gull|top edge|bottom edge/i);
  assert.equal(out.data.stage_verdicts.technique.because, beforeTech);
  const bird = out.consistency_flags.find((f) => f.feature === 'subject_conflict' && f.subject === 'bird');
  assert.ok(bird, 'expected subject_conflict on bird');
});
