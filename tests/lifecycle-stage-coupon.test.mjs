import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { couponForLifecycleStage } = require('../lib/lifecycle-stage-coupon.js');

test('annual coupon matches production stages', () => {
  assert.equal(couponForLifecycleStage('day-minus-7'), null);
  assert.equal(couponForLifecycleStage('day-minus-1'), null);
  assert.equal(couponForLifecycleStage('day-plus-7'), 'SAVE20');
  assert.equal(couponForLifecycleStage('day-plus-20'), 'REWIND20');
  assert.equal(couponForLifecycleStage('day-plus-30'), 'REWIND20');
  assert.equal(couponForLifecycleStage('day-plus-60'), 'REWIND20');
  assert.equal(couponForLifecycleStage('day-plus-90'), 'REWIND20');
});
