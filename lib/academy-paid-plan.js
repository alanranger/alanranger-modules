/**
 * Shared paid / live-plan classifier for admin tiles, Members list, and Stripe metrics.
 * Internal / protected accounts never count on tiles.
 */
const {
  PRICING,
  isInternalAcademyEmail,
  isProtectedAccount
} = require('./academy-pricing');

function planTypeOf(plan) {
  return String(plan?.plan_type || '').toLowerCase();
}

function isLiveStatus(status) {
  const s = String(status || '').toUpperCase();
  return s === 'ACTIVE' || s === 'TRIALING';
}

function isTrialPlanType(plan) {
  return planTypeOf(plan) === 'trial';
}

function isAnnualPlanType(plan) {
  return planTypeOf(plan) === 'annual';
}

function isMonthlyPlanType(plan) {
  return planTypeOf(plan) === 'monthly';
}

function isPaidPlanType(plan) {
  const t = planTypeOf(plan);
  return t === 'annual' || t === 'monthly';
}

function isValidMemberPlan(plan) {
  const t = planTypeOf(plan);
  return t === 'trial' || t === 'annual' || t === 'monthly';
}

function isLiveValidMember(plan) {
  return isValidMemberPlan(plan) && isLiveStatus(plan?.status);
}

function memberSource(member) {
  return member?.source || member?.plan_summary?.source || '';
}

function excludeFromAdminTiles(member = {}) {
  if (memberSource(member) === 'internal_test_£0') return true;
  const email = member.email;
  const memberId = member.member_id || member.id;
  if (isProtectedAccount({ email, memberId })) return true;
  if (isInternalAcademyEmail(email)) return true;
  return false;
}

function tileEligibleMember(member) {
  if (excludeFromAdminTiles(member)) return false;
  return isLiveValidMember(member?.plan_summary || {});
}

function mrrGbp(monthlyCount, monthlyPrice = PRICING.monthlyGbp) {
  return Number((Number(monthlyCount || 0) * monthlyPrice).toFixed(2));
}

function arrGbp(annualCount, monthlyCount, prices = PRICING) {
  const annual = Number(annualCount || 0) * prices.annualGbp;
  const monthlyYear = mrrGbp(monthlyCount, prices.monthlyGbp) * 12;
  return Number((annual + monthlyYear).toFixed(2));
}

function opportunityGbp(trialCount, kind = 'annual') {
  const n = Number(trialCount || 0);
  if (kind === 'monthly') return Number((n * PRICING.monthlyGbp).toFixed(2));
  return Number((n * PRICING.annualGbp).toFixed(2));
}

const ROLLING_12_MS = 365 * 24 * 60 * 60 * 1000;

function rolling12Start(now = new Date()) {
  return new Date(now.getTime() - ROLLING_12_MS);
}

function inRolling12(date, now = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return false;
  return d >= rolling12Start(now) && d <= now;
}

function countPillPair(annual, monthly, annualLabel = 'Annual', monthlyLabel = 'Monthly') {
  const a = Number(annual) || 0;
  const m = Number(monthly) || 0;
  return {
    annual: a,
    monthly: m,
    total: a + m,
    labels: [`${annualLabel} ${a}`, `${monthlyLabel} ${m}`]
  };
}

async function fetchPaidMembersSummary(supabase) {
  const { data, error } = await supabase
    .from('academy_paid_members_summary')
    .select('annual, monthly, paid_total, as_of')
    .maybeSingle();
  if (error) throw error;
  const annual = Number(data?.annual) || 0;
  const monthly = Number(data?.monthly) || 0;
  return {
    annual,
    monthly,
    paid_total: Number(data?.paid_total) || annual + monthly,
    as_of: data?.as_of || null
  };
}

function moneyPillPair(annual, monthly) {
  const a = Number(annual) || 0;
  const m = Number(monthly) || 0;
  return {
    annual: a,
    monthly: m,
    total: a + m,
    labels: [`Annual £${Math.round(a)}`, `Monthly £${Math.round(m)}`]
  };
}

module.exports = {
  planTypeOf,
  isLiveStatus,
  isTrialPlanType,
  isAnnualPlanType,
  isMonthlyPlanType,
  isPaidPlanType,
  isValidMemberPlan,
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
};
