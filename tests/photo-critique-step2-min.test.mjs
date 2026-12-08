import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { step2Points } from '../lib/photo-critique/result-framework.js';

const require = createRequire(import.meta.url);
const { validateCritique, mockCritique, STEP2_POINTS_MIN, pointsShortfall } = require('../lib/photo-critique/schema.js');
const { STEPS_SYSTEM } = require('../lib/photo-critique/claude-call.js');

test('STEP2_POINTS_MIN is 2 and prompt agrees', () => {
  assert.equal(STEP2_POINTS_MIN, 2);
  assert.match(STEPS_SYSTEM, /at least 2 separate objects/);
  assert.doesNotMatch(STEPS_SYSTEM, /at least 6 separate objects/);
});

test('critique with 2 Step 2 points (including ✓) validates and renders', () => {
  const data = mockCritique({ intention: 'quiet light', genre: 'Landscape' });
  data.step2.points = [
    { label: 'Route', text: 'The eye finds the subject.', status: 'ok' },
    { label: 'Right edge', text: 'A bright patch pulls the eye away.', status: 'warn' }
  ];
  assert.equal(validateCritique(data), null);
  assert.equal(pointsShortfall(data), null);
  const rendered = step2Points(data.step2);
  assert.equal(rendered.length, 2);
  assert.equal(rendered[0].status, 'ok');
  assert.equal(rendered[1].status, 'warn');
});

test('critique with 0 Step 2 points fails with a clear message', () => {
  const data = mockCritique({ intention: 'quiet light', genre: 'Landscape' });
  data.step2.points = [];
  assert.match(String(validateCritique(data)), /step2\.points need ≥2 \(got 0\)/);
  assert.match(String(pointsShortfall(data)), /step2\.points has 0, need ≥2/);
});

test('critique with 1 Step 2 point still fails', () => {
  const data = mockCritique({ intention: 'quiet light', genre: 'Landscape' });
  data.step2.points = [{ label: 'Route', text: 'The eye finds the subject.', status: 'ok' }];
  assert.match(String(validateCritique(data)), /step2\.points need ≥2 \(got 1\)/);
});
