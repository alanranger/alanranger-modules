import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getAcademyInvoicePlanKind } = require('../lib/academyStripeConfig.js');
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
  inRolling12,
  countPillPair,
  moneyPillPair,
  fetchPaidMembersSummary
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
  assert.equal(excludeFromAdminTiles({
    member_id: 'mem_cmjyljfkm0hxg0sntegon6ghi',
    plan_summary: { plan_type: 'annual', status: 'ACTIVE' }
  }), true);
  assert.equal(excludeFromAdminTiles({ email: 'sam@example.test', plan_summary: { plan_type: 'annual', status: 'ACTIVE' } }), false);
  assert.equal(excludeFromAdminTiles({
    email: 'algenon@hotmail.com',
    member_id: 'mem_cmjyljfkm0hxg0sntegon6ghi',
    plan_summary: { plan_type: 'annual', status: 'ACTIVE', is_paid: true },
  }), true);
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

test('kpi pills split the tile figure, not member counts', () => {
  const convRate = countPillPair(5, 0, '→ Annual', '→ Monthly');
  assert.equal(convRate.annual + convRate.monthly, 5);
  assert.deepEqual(convRate.labels, ['→ Annual 5', '→ Monthly 0']);

  const conversions = countPillPair(22, 0);
  assert.equal(conversions.annual + conversions.monthly, 22);

  const totalRevenue = moneyPillPair(2329, 0);
  assert.equal(Math.round(totalRevenue.annual) + Math.round(totalRevenue.monthly), 2329);
  assert.deepEqual(totalRevenue.labels, ['Annual £2329', 'Monthly £0']);

  const convRevenue = moneyPillPair(1480, 0);
  assert.equal(Math.round(convRevenue.annual) + Math.round(convRevenue.monthly), 1480);

  const arr = moneyPillPair(2291, 0);
  assert.equal(Math.round(arr.annual) + Math.round(arr.monthly), 2291);

  const netPaid = moneyPillPair(237, 0);
  assert.equal(Math.round(netPaid.annual) + Math.round(netPaid.monthly), 237);

  const directPaid = moneyPillPair(0, 0);
  assert.equal(Math.round(directPaid.annual) + Math.round(directPaid.monthly), 0);

  const atRisk = moneyPillPair(0, 0);
  assert.equal(Math.round(atRisk.annual) + Math.round(atRisk.monthly), 0);

  const paidMembers = countPillPair(27, 0);
  assert.equal(paidMembers.annual + paidMembers.monthly, 27);
});

test('paid members summary maps Academy view (complimentary and internals already dropped)', async () => {
  const sb = {
    from() {
      return {
        select() {
          return { maybeSingle: async () => ({ data: { annual: 25, monthly: 1, paid_total: 26, as_of: '2026-12-30' }, error: null }) };
        }
      };
    }
  };
  const h = await fetchPaidMembersSummary(sb);
  assert.equal(h.annual, 25);
  assert.equal(h.monthly, 1);
  assert.equal(h.paid_total, 26);
});

test('invoice plan kind follows Stripe price ids', () => {
  assert.equal(getAcademyInvoicePlanKind({
    lines: { data: [{ price: { id: 'price_1Us0Hu4mPKLoo2btvqp0l6IL' } }] }
  }), 'monthly');
  assert.equal(getAcademyInvoicePlanKind({
    lines: { data: [{ price: { id: 'price_1Sie474mPKLoo2btIfTbxoxk' } }] }
  }), 'annual');
});

test('rolling 12 months includes now and last year, not 13 months ago', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  assert.equal(inRolling12(now, now), true);
  assert.equal(inRolling12(new Date('2026-01-01T00:00:00Z'), now), true);
  assert.equal(inRolling12(rolling12Start(now), now), true);
  assert.equal(inRolling12(new Date('2025-12-01T00:00:00Z'), now), false);
});
