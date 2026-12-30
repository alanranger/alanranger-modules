/**
 * Stripe admin ARR cohort = academy_paid_members_current.
 * Map member IDs from Stripe metadata (sub or customer), then plan_events
 * customers. Cache plan_summary.customer_id is often null for internals.
 */
const { isProtectedAccount } = require('./academy-pricing');

function stripeCustomerIdFromMember(member) {
  const plan = member?.plan_summary || {};
  const raw = plan.customer_id || plan.stripe_customer_id || plan.customer || plan.customerId || null;
  if (typeof raw === 'string' && raw) return raw;
  if (raw && typeof raw === 'object' && raw.id) return String(raw.id);
  return '';
}

function stripeCustomerIdFromSubscription(sub) {
  const c = sub?.customer;
  return typeof c === 'string' ? c : (c && c.id) || '';
}

function customerEmailFromSubscription(sub) {
  const c = sub?.customer;
  if (c && typeof c === 'object' && c.email) return c.email;
  return '';
}

function memberIdFromStripeMetadata(obj) {
  const md = obj?.metadata || {};
  const raw = md.msMemberId || md.ms_member_id || md.memberId || md.member_id || '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function memberIdFromStripeSub(sub) {
  const fromSub = memberIdFromStripeMetadata(sub);
  if (fromSub) return fromSub;
  const customer = sub?.customer;
  if (customer && typeof customer === 'object') return memberIdFromStripeMetadata(customer);
  return '';
}

/**
 * @param {string[]} internalMemberIds
 * @param {{ member_id?: string, plan_summary?: object }[]} members
 */
function stripeCustomersForInternalMembers(internalMemberIds, members) {
  const want = new Set((internalMemberIds || []).map(String).filter(Boolean));
  const customers = new Set();
  for (const member of members || []) {
    if (!want.has(member.member_id)) continue;
    const cus = stripeCustomerIdFromMember(member);
    if (cus) customers.add(cus);
  }
  return customers;
}

function subscriptionExcludedFromStripeReporting(sub, excludedStripeCustomers) {
  const stripeCustomerId = stripeCustomerIdFromSubscription(sub);
  const email = customerEmailFromSubscription(sub);
  if (isProtectedAccount({ email, stripeCustomerId })) return true;
  if (stripeCustomerId && excludedStripeCustomers && excludedStripeCustomers.has(stripeCustomerId)) {
    return true;
  }
  return false;
}

function subscriptionInPaidReportingCohort(sub, paidMemberIds, paidStripeCustomers, excludedStripeCustomers) {
  if (subscriptionExcludedFromStripeReporting(sub, excludedStripeCustomers)) return false;
  const memberId = memberIdFromStripeSub(sub);
  if (memberId) return !!(paidMemberIds && paidMemberIds.has(memberId));
  const cus = stripeCustomerIdFromSubscription(sub);
  if (cus && paidStripeCustomers && paidStripeCustomers.has(cus)) return true;
  return false;
}

function arrCohortMismatch(subCount, paidMemberCount) {
  return Number(subCount || 0) !== Number(paidMemberCount || 0);
}

async function loadInternalStripeCustomerIds(supabase) {
  if (!supabase) return new Set();
  const { data: internalRows, error: internalErr } = await supabase
    .from('academy_internal_accounts')
    .select('member_id');
  if (internalErr) {
    console.warn('[stripe-reporting-exclusions] academy_internal_accounts:', internalErr.message);
    return new Set();
  }
  const memberIds = (internalRows || []).map((r) => r.member_id).filter(Boolean);
  if (!memberIds.length) return new Set();

  const customers = new Set();
  const { data: members, error: memberErr } = await supabase
    .from('ms_members_cache')
    .select('member_id, plan_summary')
    .in('member_id', memberIds);
  if (memberErr) {
    console.warn('[stripe-reporting-exclusions] ms_members_cache:', memberErr.message);
  } else {
    for (const cus of stripeCustomersForInternalMembers(memberIds, members || [])) {
      customers.add(cus);
    }
  }

  const { data: events, error: eventErr } = await supabase
    .from('academy_plan_events')
    .select('stripe_customer_id')
    .in('ms_member_id', memberIds);
  if (eventErr) {
    console.warn('[stripe-reporting-exclusions] academy_plan_events internals:', eventErr.message);
  } else {
    for (const row of events || []) {
      if (row.stripe_customer_id) customers.add(row.stripe_customer_id);
    }
  }
  return customers;
}

async function loadPaidReportingSets(supabase) {
  const empty = {
    paidMembers: [],
    paidMemberIds: new Set(),
    paidStripeCustomers: new Set(),
    customerIdByPaidMember: new Map()
  };
  if (!supabase) return empty;

  const { data: paidRows, error: paidErr } = await supabase
    .from('academy_paid_members_current')
    .select('member_id, plan_type');
  if (paidErr) {
    console.warn('[stripe-reporting-exclusions] academy_paid_members_current:', paidErr.message);
    return empty;
  }
  const paidMembers = (paidRows || [])
    .map((r) => ({
      member_id: r.member_id,
      plan_type: String(r.plan_type || '').toLowerCase()
    }))
    .filter((r) => r.member_id);
  const paidMemberIds = new Set(paidMembers.map((r) => r.member_id));
  const paidStripeCustomers = new Set();
  const customerIdByPaidMember = new Map();
  if (!paidMemberIds.size) {
    return { paidMembers, paidMemberIds, paidStripeCustomers, customerIdByPaidMember };
  }

  const { data: events, error: eventErr } = await supabase
    .from('academy_plan_events')
    .select('ms_member_id, stripe_customer_id')
    .in('ms_member_id', [...paidMemberIds]);
  if (eventErr) {
    console.warn('[stripe-reporting-exclusions] academy_plan_events paid:', eventErr.message);
  } else {
    for (const row of events || []) {
      if (!row.stripe_customer_id) continue;
      paidStripeCustomers.add(row.stripe_customer_id);
      if (row.ms_member_id) customerIdByPaidMember.set(row.ms_member_id, row.stripe_customer_id);
    }
  }
  return { paidMembers, paidMemberIds, paidStripeCustomers, customerIdByPaidMember };
}

function listPriceFallbackMembers(paidMembers, reportingSubs, customerIdByPaidMember) {
  const mappedIds = new Set();
  const reportingCustomers = new Set();
  for (const sub of reportingSubs || []) {
    const mid = memberIdFromStripeSub(sub);
    if (mid) mappedIds.add(mid);
    const cus = stripeCustomerIdFromSubscription(sub);
    if (cus) reportingCustomers.add(cus);
  }
  return (paidMembers || []).filter((m) => {
    if (mappedIds.has(m.member_id)) return false;
    const cus = customerIdByPaidMember && customerIdByPaidMember.get(m.member_id);
    return !(cus && reportingCustomers.has(cus));
  });
}

module.exports = {
  stripeCustomerIdFromMember,
  stripeCustomerIdFromSubscription,
  stripeCustomersForInternalMembers,
  memberIdFromStripeSub,
  subscriptionExcludedFromStripeReporting,
  subscriptionInPaidReportingCohort,
  arrCohortMismatch,
  loadInternalStripeCustomerIds,
  loadPaidReportingSets,
  listPriceFallbackMembers
};
