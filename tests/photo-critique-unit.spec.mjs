import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { costPenceFromUsage, pricesFor, USD_TO_GBP } = require('../lib/photo-critique/pricing.js');
const { isTransientApiError, extractToolInput } = require('../lib/photo-critique/claude-call.js');
const { validateCritique, mockCritique } = require('../lib/photo-critique/schema.js');

test('Opus and Sonnet prices match Alan’s table', () => {
  expect(pricesFor('claude-opus-5-5')).toMatchObject({ input: 4, output: 20 });
  expect(pricesFor('claude-sonnet-5-5')).toMatchObject({ input: 2, output: 10 });
});

test('cost pence uses USD→GBP config', () => {
  // 1M input + 1M output Opus = $4 + $20 = $24 → ×0.79 → 1896 pence
  const pence = costPenceFromUsage('claude-opus-5-5', {
    input_tokens: 1_000_000,
    output_tokens: 1_000_000
  });
  expect(pence).toBe(Math.round(24 * USD_TO_GBP * 100 * 100) / 100);
});

test('max_tokens stop is not treated as transient', () => {
  const err = new Error('cut off');
  err.stop_reason = 'max_tokens';
  expect(isTransientApiError(err)).toBe(false);
});

test('truncated free-text JSON is no longer required — tool input is used', () => {
  const resp = {
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', name: 'submit_critique', input: mockCritique({ intention: 'x' }) }]
  };
  const data = extractToolInput(resp, 'submit_critique');
  expect(validateCritique(data)).toBeNull();
});

test('extractToolInput fails cleanly when cut off without a tool block', () => {
  const resp = {
    stop_reason: 'max_tokens',
    content: [{ type: 'text', text: '```json\n{"title":' }]
  };
  expect(() => extractToolInput(resp, 'submit_critique')).toThrow(/did not return tool/);
});
