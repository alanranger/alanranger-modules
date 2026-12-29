import test from 'node:test';
import assert from 'node:assert/strict';
import { lifecycleProgressBlock } from '../lib/lifecycle-progress-copy.js';
import { formatCouponExpiryDate } from '../lib/reengage-link.js';

test('zero modules uses honest first-step copy', () => {
  const line = lifecycleProgressBlock('day-plus-20', {
    modulesOpened: 0,
    nextModuleLabel: '#01 · Exposure (Foundation)',
    badgeGapPhrase: 'a single step',
    nextBadge: 'Foundation',
  });
  assert.match(line, /hadn't opened a module yet/i);
  assert.doesNotMatch(line, /single step/i);
  assert.doesNotMatch(line, /0 modules/i);
});

test('coupon expiry includes calendar year', () => {
  const sendMs = Date.UTC(2027, 2, 6, 12, 0, 0);
  const formatted = formatCouponExpiryDate(sendMs, 7);
  assert.match(formatted, /2027/);
});