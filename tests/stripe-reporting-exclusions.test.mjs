import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  stripeCustomersForInternalMembers,
  subscriptionExcludedFromStripeReporting
} = require('../lib/stripe-reporting-exclusions.js');

test('internal member maps to Stripe customer and sub is excluded from ARR cohort', () => {
  const staffId = 'mem_cmlawp8jq09ka0sqe90ya793t';
  const cus = 'cus_staff_internal_example';
  const excluded = stripeCustomersForInternalMembers(
    [staffId],
    [{ member_id: staffId, plan_summary: { customer_id: cus } }]
  );
  assert.equal(excluded.has(cus), true);

  const sub = {
    id: 'sub_internal',
    status: 'active',
    customer: cus,
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(subscriptionExcludedFromStripeReporting(sub, excluded), true);

  const payingSub = {
    id: 'sub_paid',
    status: 'active',
    customer: 'cus_real_payer',
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(subscriptionExcludedFromStripeReporting(payingSub, excluded), false);
});