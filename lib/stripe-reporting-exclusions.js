/**
 * Stripe admin tiles exclude academy_internal_accounts (member IDs) mapped via ms_members_cache.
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

  const { data: members, error: memberErr } = await supabase
    .from('ms_members_cache')
    .select('member_id, plan_summary')
    .in('member_id', memberIds);
  if (memberErr) {
    console.warn('[stripe-reporting-exclusions] ms_members_cache:', memberErr.message);
    return new Set();
  }
  return stripeCustomersForInternalMembers(memberIds, members || []);
}

module.exports = {
  stripeCustomerIdFromMember,
  stripeCustomerIdFromSubscription,
  stripeCustomersForInternalMembers,
  subscriptionExcludedFromStripeReporting,
  loadInternalStripeCustomerIds
};