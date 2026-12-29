import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  isValidMemberPlan,
  isPaidPlanType,
  isLiveValidMember,
  excludeFromAdminTiles,
  tileEligibleMember,
  mrrGbp,
  arrGbp,
  opportunityGbp,
  rolling12Start,
  inRolling12
} = require('../lib/academy-paid-plan.js');

test('monthly is a valid live member plan', () => {
  const plan = { plan_type: 'monthly', status: 'ACTIVE' };
  assert.equal(isValidMemberPlan(plan), true);
  assert.equal(isPaidPlanType(plan), true);
  assert.equal(isLiveValidMember(plan), true);
});

test('canceled monthly is not live', () => {
  assert.equal(isLiveValidMember({ plan_type: 'monthly', status: 'CANCELED' }), false);
});

test('internals and £0 test source drop from tiles', () => {
  assert.equal(excludeFromAdminTiles({ email: 'info@alanranger.com', plan_summary: { plan_type: 'annual', status: 'ACTIVE' } }), true);
  assert.equal(excludeFromAdminTiles({ email: 'marketing@alanranger.com', plan_summary: { plan_type: 'annual', status: 'ACTIVE' } }), true);
  assert.equal(excludeFromAdminTiles({ email: 'sam@example.test', source: 'internal_test_£0' }), true);
  assert.equal(excludeFromAdminTiles({ email: 'sam@example.test', plan_summary: { plan_type: 'annual', status: 'ACTIVE' } }), false);
});

test('one monthly fixture: MRR £8.99 and ARR adds £107.88', () => {
  assert.equal(mrrGbp(1), 8.99);
  assert.equal(arrGbp(27, 1), Number((27 * 79 + 8.99 * 12).toFixed(2)));
  assert.equal(opportunityGbp(10, 'annual'), 790);
  assert.equal(opportunityGbp(10, 'monthly'), 89.9);
});

test('tileEligibleMember includes monthly and excludes internals', () => {
  const monthly = {
    email: 'monthly@example.test',
    member_id: 'mem_m1',
    plan_summary: { plan_type: 'monthly', status: 'ACTIVE' }
  };
  assert.equal(tileEligibleMember(monthly), true);
  assert.equal(tileEligibleMember({ ...monthly, email: 'info@alanranger.com' }), false);
});

test('rolling 12 months includes now and last year, not 13 months ago', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  assert.equal(inRolling12(now, now), true);
  assert.equal(inRolling12(new Date('2026-01-01T00:00:00Z'), now), true);
  assert.equal(inRolling12(rolling12Start(now), now), true);
  assert.equal(inRolling12(new Date('2025-12-01T00:00:00Z'), now), false);
});
