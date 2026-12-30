import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  stripeCustomersForInternalMembers,
  subscriptionExcludedFromStripeReporting,
  memberIdFromStripeSub,
  subscriptionInPaidReportingCohort,
  arrCohortMismatch,
  listPriceFallbackMembers
} = require('../lib/stripe-reporting-exclusions.js');

const STAFF_ID = 'mem_cmlawp8jq09ka0sqe90ya793t';
const PAID_ID = 'mem_paid_annual_example';
const STAFF_CUS = 'cus_TvgD06rnm8NUtB';
const PAID_CUS = 'cus_real_payer';

test('internal member maps to Stripe customer and sub is excluded from ARR cohort', () => {
  const excluded = stripeCustomersForInternalMembers(
    [STAFF_ID],
    [{ member_id: STAFF_ID, plan_summary: { customer_id: STAFF_CUS } }]
  );
  assert.equal(excluded.has(STAFF_CUS), true);

  const sub = {
    id: 'sub_internal',
    status: 'active',
    customer: STAFF_CUS,
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(subscriptionExcludedFromStripeReporting(sub, excluded), true);

  const payingSub = {
    id: 'sub_paid',
    status: 'active',
    customer: PAID_CUS,
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(subscriptionExcludedFromStripeReporting(payingSub, excluded), false);
});

test('null cache customer_id: Stripe metadata.msMemberId maps staff out of paid cohort', () => {
  const paidIds = new Set([PAID_ID]);
  const paidCustomers = new Set([PAID_CUS]);
  const excluded = new Set();

  const staffSub = {
    id: 'sub_staff',
    status: 'active',
    customer: { id: STAFF_CUS, metadata: { msMemberId: STAFF_ID } },
    metadata: { msMemberId: STAFF_ID },
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(memberIdFromStripeSub(staffSub), STAFF_ID);
  assert.equal(
    subscriptionInPaidReportingCohort(staffSub, paidIds, paidCustomers, excluded),
    false
  );

  const paidSub = {
    id: 'sub_paid',
    status: 'active',
    customer: { id: PAID_CUS, metadata: {} },
    metadata: { msMemberId: PAID_ID },
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(
    subscriptionInPaidReportingCohort(paidSub, paidIds, paidCustomers, excluded),
    true
  );
});

test('null cache customer_id: customer metadata.msMemberId still maps when sub metadata empty', () => {
  const paidIds = new Set([PAID_ID]);
  const staffSub = {
    id: 'sub_staff_cust_md',
    status: 'active',
    customer: { id: STAFF_CUS, metadata: { ms_member_id: STAFF_ID } },
    metadata: {},
    items: { data: [{ price: { recurring: { interval: 'year' }, unit_amount: 7900 } }] }
  };
  assert.equal(memberIdFromStripeSub(staffSub), STAFF_ID);
  assert.equal(
    subscriptionInPaidReportingCohort(staffSub, paidIds, new Set(), new Set()),
    false
  );
});

test('no metadata: paid plan_events customer stays in; unknown orphan drops', () => {
  const paidIds = new Set([PAID_ID]);
  const paidCustomers = new Set([PAID_CUS]);
  const excluded = new Set([STAFF_CUS]);

  const paidNoMeta = {
    id: 'sub_paid_no_meta',
    status: 'active',
    customer: PAID_CUS
  };
  assert.equal(
    subscriptionInPaidReportingCohort(paidNoMeta, paidIds, paidCustomers, excluded),
    true
  );

  const orphan = {
    id: 'sub_orphan',
    status: 'active',
    customer: 'cus_unknown_orphan'
  };
  assert.equal(
    subscriptionInPaidReportingCohort(orphan, paidIds, paidCustomers, excluded),
    false
  );

  const staffNoMeta = {
    id: 'sub_staff_no_meta',
    status: 'active',
    customer: STAFF_CUS
  };
  assert.equal(
    subscriptionInPaidReportingCohort(staffNoMeta, paidIds, paidCustomers, excluded),
    false
  );
});

test('ARR mismatch when Stripe sub count differs from paid members', () => {
  assert.equal(arrCohortMismatch(27, 26), true);
  assert.equal(arrCohortMismatch(26, 26), false);
});

test('list-price fallback skips members already mapped by metadata or customer', () => {
  const paidMembers = [
    { member_id: PAID_ID, plan_type: 'annual' },
    { member_id: 'mem_no_stripe', plan_type: 'annual' }
  ];
  const reportingSubs = [
    { id: 'sub_paid', metadata: { msMemberId: PAID_ID }, customer: PAID_CUS }
  ];
  const byMember = new Map([[PAID_ID, PAID_CUS]]);
  const fallback = listPriceFallbackMembers(paidMembers, reportingSubs, byMember);
  assert.deepEqual(fallback.map((m) => m.member_id), ['mem_no_stripe']);
});
