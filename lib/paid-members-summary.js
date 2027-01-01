/**
 * Canonical Paid Academy member counts for admin tiles and GEO Audit.
 * Matches Members list ?plan=paid plus excludeFromAdminTiles.
 */
const {
  excludeFromAdminTiles,
  isAnnualPlanType,
  isMonthlyPlanType,
  isLiveStatus
} = require('./academy-paid-plan');
const { INTERNAL_ACCOUNTS } = require('./academy-pricing');

function isPaidLiveMember(member) {
  if (excludeFromAdminTiles(member)) return false;
  const plan = member?.plan_summary || {};
  if (!plan.is_paid) return false;
  if (!isLiveStatus(plan.status)) return false;
  return isAnnualPlanType(plan) || isMonthlyPlanType(plan);
}

function summarizePaidMembers(members) {
  let annual = 0;
  let monthly = 0;
  const annualIds = [];
  const monthlyIds = [];
  for (const member of members || []) {
    if (!isPaidLiveMember(member)) continue;
    const plan = member.plan_summary || {};
    if (isMonthlyPlanType(plan)) {
      monthly += 1;
      if (member.member_id) monthlyIds.push(member.member_id);
    } else if (isAnnualPlanType(plan)) {
      annual += 1;
      if (member.member_id) annualIds.push(member.member_id);
    }
  }
  return {
    total: annual + monthly,
    annual,
    monthly,
    annual_member_ids: annualIds,
    monthly_member_ids: monthlyIds,
    as_of: new Date().toISOString(),
    internal_member_ids: INTERNAL_ACCOUNTS.map((a) => a.memberId).filter(Boolean)
  };
}

/** Members in GEO/history counts but not in admin Paid tile (29 vs 26 diagnosis). */
function diffPaidMemberIds(historyIds, summary) {
  const paidSet = new Set([
    ...(summary.annual_member_ids || []),
    ...(summary.monthly_member_ids || [])
  ]);
  const extras = [];
  for (const id of historyIds || []) {
    if (!id || paidSet.has(id)) continue;
    extras.push(id);
  }
  return extras;
}

module.exports = {
  isPaidLiveMember,
  summarizePaidMembers,
  diffPaidMemberIds
};