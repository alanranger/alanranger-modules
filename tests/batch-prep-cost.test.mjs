import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { isBatchPrepComplete } = require('../lib/photo-critique/batch.js');
const { gbpFromUsd, UK_VAT } = require('../lib/photo-critique/api-funding.js');

test('isBatchPrepComplete requires genre and intention', () => {
  assert.equal(isBatchPrepComplete({ genre: 'Landscape', intention: 'Test' }), true);
  assert.equal(isBatchPrepComplete({ genre: 'Landscape', intention: '' }), false);
  assert.equal(isBatchPrepComplete({ genre: '', intention: 'x' }), false);
});

test('gbpFromUsd applies VAT only for spend figures', () => {
  assert.equal(gbpFromUsd(100, 0.79, { inclVat: false }), 79);
  assert.equal(gbpFromUsd(100, 0.79, { inclVat: true }), Math.round(100 * 0.79 * UK_VAT * 100) / 100);
});