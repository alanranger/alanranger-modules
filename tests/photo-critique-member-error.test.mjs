import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  memberFacingRunError,
  MEMBER_CRITIQUE_FAILURE
} = require('../lib/photo-critique/member-errors.js');
const {
  shouldSpendCritiqueCredit,
  tryReeditComparison
} = require('../lib/photo-critique/run-critique.js');
const { COMPARISON_MAX_TOKENS } = require('../lib/photo-critique/claude-call.js');
const { mockCritique, validateCritique } = require('../lib/photo-critique/schema.js');

test('total failure is plain English with no token or schema wording', () => {
  const raw = 'Model reply was cut off (max_tokens). Raise the limit or shorten the schema.';
  const out = memberFacingRunError(raw);
  assert.equal(out, MEMBER_CRITIQUE_FAILURE);
  assert.equal(/max_tokens|schema|request_id/i.test(out), false);
  assert.match(out, /haven.t been charged/i);
});

test('member credit spends only on a complete member critique', () => {
  assert.equal(shouldSpendCritiqueCredit('member', 'complete'), true);
  assert.equal(shouldSpendCritiqueCredit('member', 'failed'), false);
  assert.equal(shouldSpendCritiqueCredit('test_batch', 'complete'), false);
});

test('comparison output cap is above the measured 800-token cutoff', () => {
  assert.equal(COMPARISON_MAX_TOKENS > 800, true);
  assert.equal(COMPARISON_MAX_TOKENS, 2048);
});

test('comparison-step failure keeps the critique and flags admin', async () => {
  const base = mockCritique({ intention: 'quiet pier', genre: 'Landscape' });
  const out = await tryReeditComparison({
    reedit: { main_issue: 'bright sky', edits: ['darken sky'] },
    critiqueJson: base,
    consistencyFlags: null,
    attempt_log: [],
    model: 'mock',
    criteriaText: 'x',
    workingBuffer: null,
    workingJpeg: Buffer.alloc(0),
    lockedRecord: () => Promise.resolve(),
    logGate: Promise.resolve(),
    compareFn: async () => {
      const err = new Error('Model reply was cut off (max_tokens). Raise the limit or shorten the schema.');
      err.stop_reason = 'max_tokens';
      throw err;
    }
  });
  assert.match(out.skipped, /max_tokens/);
  assert.equal(out.critiqueJson.comparison, undefined);
  assert.equal(out.skipEntry.stop_reason, 'max_tokens');
  assert.equal(out.consistencyFlags.some((f) => f.feature === 'comparison_skipped'), true);
  assert.equal(validateCritique(out.critiqueJson), null);
});
