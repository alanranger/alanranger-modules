import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  PRICING,
  kindFromIds,
  classifyConnections,
  pickPreferredConnection,
  isProtectedAccount,
  isPaidPriceId,
  publicPricingPayload
} = require('../lib/academy-pricing.js');
const { classifyPlan, planSummaryFromMember } = require('../lib/photo-critique/credits.js');
const { shouldCancelMonthlyForDoublePlan } = require('../lib/academy-monthly-offer.js');

test('kindFromIds uses plan and price IDs, not names', () => {
  assert.equal(kindFromIds(PRICING.memberstack.monthlyPlanId, ''), 'monthly');
  assert.equal(kindFromIds('', PRICING.memberstack.monthlyPriceId), 'monthly');
  assert.equal(kindFromIds('', PRICING.stripe.monthlyPriceId), 'monthly');
  assert.equal(kindFromIds(PRICING.memberstack.annualPlanId, ''), 'annual');
  assert.equal(kindFromIds(PRICING.memberstack.trialPlanId, ''), 'trial');
  assert.equal(kindFromIds('pln_something-else', 'prc_unknown'), null);
});

test('paid+ACTIVE unknown plan is not annual', () => {
  const summary = {
    is_paid: true,
    is_trial: false,
    status: 'ACTIVE',
    plan_id: 'pln_unknown',
    plan_type: null
  };
  assert.equal(classifyPlan(summary).kind, 'none');
});

test('monthly plan ID classifies as monthly', () => {
  const member = {
    status: 'ACTIVE',
    auth: { email: 'sam@example.test' },
    planConnections: [{
      status: 'ACTIVE',
      planId: PRICING.memberstack.monthlyPlanId,
      planName: 'Academy Monthly Membership'
    }]
  };
  const summary = planSummaryFromMember(member);
  assert.equal(summary.plan_type, 'monthly');
  assert.equal(classifyPlan(summary).kind, 'monthly');
});

test('annual members are annual even if name says membership', () => {
  const member = {
    status: 'ACTIVE',
    auth: { email: 'ann@example.test' },
    planConnections: [{
      status: 'ACTIVE',
      planId: PRICING.memberstack.annualPlanId,
      planName: 'Academy Membership'
    }]
  };
  const summary = planSummaryFromMember(member);
  assert.equal(summary.plan_type, 'annual');
  assert.equal(classifyPlan(summary).kind, 'annual');
});

test('Alan Hotmail test member id is protected', () => {
  assert.equal(isProtectedAccount({ memberId: 'mem_cmjyljfkm0hxg0sntegon6ghi' }), true);
  assert.equal(isProtectedAccount({ stripeCustomerId: 'cus_Tj0y2DPk0YYUzU' }), true);
  assert.equal(isProtectedAccount({ memberId: 'mem_real_customer' }), false);
});

test('Ruby and demo never classify as paid', () => {
  assert.equal(isProtectedAccount({ email: 'ruby@alanranger.com' }), true);
  assert.equal(isProtectedAccount({ memberId: 'demo_abc' }), true);
  assert.equal(isProtectedAccount({ memberId: 'mem_cmjyljfkm0hxg0sntegon6ghi' }), true);
  assert.equal(
    isProtectedAccount({ email: 'algenon@hotmail.com', memberId: 'mem_cmjyljfkm0hxg0sntegon6ghi' }),
    true
  );
  const ruby = planSummaryFromMember({
    id: 'mem_ruby',
    auth: { email: 'ruby@alanranger.com' },
    planConnections: [{ status: 'ACTIVE', planId: PRICING.memberstack.monthlyPlanId }]
  });
  assert.equal(ruby.plan_type, null);
  assert.equal(ruby.is_paid, false);
  assert.equal(classifyPlan(ruby).kind, 'none');
});

test('double annual+monthly flags and prefers annual', () => {
  const connections = [
    { status: 'ACTIVE', planId: PRICING.memberstack.monthlyPlanId, planName: 'Monthly' },
    { status: 'ACTIVE', planId: PRICING.memberstack.annualPlanId, planName: 'Annual' }
  ];
  const result = classifyConnections(connections);
  assert.equal(result.plan_type, 'annual');
  assert.equal(result.double_plan, true);
  const preferred = pickPreferredConnection(connections, result);
  assert.equal(preferred.planId, PRICING.memberstack.annualPlanId);
  const summary = planSummaryFromMember({
    auth: { email: 'info@example.test' },
    planConnections: connections
  });
  assert.equal(summary.plan_type, 'annual');
  assert.equal(summary.double_plan, true);
  assert.equal(summary.plan_id, PRICING.memberstack.annualPlanId);
});

test('webhook cancels monthly when annual already billed', () => {
  assert.equal(shouldCancelMonthlyForDoublePlan('invoice.paid', 'monthly', true, 1), true);
  assert.equal(shouldCancelMonthlyForDoublePlan('customer.subscription.created', 'monthly', true, 1), true);
  assert.equal(shouldCancelMonthlyForDoublePlan('invoice.paid', 'annual', true, 1), true);
  assert.equal(shouldCancelMonthlyForDoublePlan('invoice.paid', 'monthly', false, 1), false);
  assert.equal(shouldCancelMonthlyForDoublePlan('customer.updated', 'monthly', true, 1), false);
});

test('public payload keeps monthly IDs when flag is off', () => {
  const off = publicPricingPayload(false);
  assert.equal(off.monthly_offer_enabled, false);
  assert.equal(off.monthly.gbp, 8.99);
  assert.equal(off.annual.gbp, 79);
  assert.equal(isPaidPriceId(PRICING.stripe.monthlyPriceId), true);
});
