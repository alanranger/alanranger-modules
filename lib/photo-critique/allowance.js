/** Compatibility shim — Photo Critique allowance now uses the credits ledger. */
const {
  allowanceFromCredits,
  assertHasCredit,
  creditsPerMonth
} = require('./credits');

async function monthlyLimit(sb) {
  return creditsPerMonth(sb);
}

function monthStartIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

async function usedThisMonth(sb, memberId, now = new Date()) {
  // Legacy helper kept for tests: completed + in-flight this UTC month (old behaviour).
  const { count, error } = await sb
    .from('critiques')
    .select('id', { count: 'exact', head: true })
    .eq('member_id', memberId)
    .eq('source', 'member')
    .gte('created_at', monthStartIso(now))
    .neq('status', 'failed');
  if (error) throw new Error(error.message || JSON.stringify(error));
  return count || 0;
}

async function allowanceOf(sb, memberId, { unlimited = false, email = null, member = null } = {}) {
  return allowanceFromCredits(sb, memberId, { unlimited, email, member });
}

module.exports = {
  monthlyLimit,
  usedThisMonth,
  allowanceOf,
  monthStartIso,
  assertHasCredit
};
