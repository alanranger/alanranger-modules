/** Credits ledger for Photo Critique (plan-aware: annual 3/month, trial 1 one-off). */

const { DASHBOARD_URL } = require('../site-urls');

const ANNUAL_PLAN_KEY = 'academy_annual';
const TRIAL_PLAN_KEY = 'academy_trial';
const TRIAL_MONTH_KEY = 'trial'; // reused month_key slot => one trial grant per account
const UPGRADE_URL = process.env.ACADEMY_UPGRADE_URL || DASHBOARD_URL;

function londonMonthKey(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  return `${y}-${m}`;
}

function monthEndLondonIso(d = new Date()) {
  // End of current London calendar month as ISO timestamptz
  const key = londonMonthKey(d);
  const [y, m] = key.split('-').map(Number);
  // noon UTC on last day avoids DST edge issues for expiry compare
  const last = new Date(Date.UTC(y, m, 0, 23, 59, 59));
  return last.toISOString();
}

function monthLabelLondon(d = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', month: 'long' }).format(d);
}

function nextResetLabel(d = new Date()) {
  const key = londonMonthKey(d);
  const [y, m] = key.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)); // first of next month
  return next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function nextMonthFirstLabel(d = new Date()) {
  const key = londonMonthKey(d);
  const [y, m] = key.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)); // first of next month
  return `1 ${next.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
}

function trialFallbackIso(d = new Date()) {
  return new Date(d.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();
}

async function ensureAccount(sb, { memberstackId, email = null, isUnlimited = false }) {
  if (!memberstackId && !email) throw new Error('memberstackId or email required');
  let q = sb.from('credit_accounts').select('*');
  if (memberstackId) q = q.eq('memberstack_id', memberstackId);
  else q = q.eq('email', email);
  const { data: existing } = await q.maybeSingle();
  if (existing) {
    const patch = {};
    if (isUnlimited && !existing.is_unlimited) patch.is_unlimited = true;
    if (email && !existing.email) patch.email = email;
    if (Object.keys(patch).length) {
      await sb.from('credit_accounts').update(patch).eq('id', existing.id);
      return { ...existing, ...patch };
    }
    return existing;
  }
  const { data, error } = await sb.from('credit_accounts').insert({
    memberstack_id: memberstackId || null,
    email,
    is_unlimited: !!isUnlimited
  }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}

async function balanceOf(sb, accountId) {
  const { data, error } = await sb.rpc('credit_balance', { p_account_id: accountId });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}

/** Credits for a data-driven plan row (credits_per_month OR one-off credits). */
async function planCredits(sb, planKey, fallback) {
  const { data } = await sb
    .from('credit_plans')
    .select('credits_per_month, credits')
    .eq('plan_key', planKey)
    .eq('active', true)
    .maybeSingle();
  const n = data?.credits_per_month ?? data?.credits;
  return Number.isFinite(n) ? n : fallback;
}

/** Legacy helper: the standard annual monthly allowance. */
async function creditsPerMonth(sb) {
  return planCredits(sb, ANNUAL_PLAN_KEY, 3);
}

/** Map a Memberstack plan_summary to a critique plan. */
function classifyPlan(ps) {
  if (!ps) return { kind: 'none', trialEndIso: null };
  if (ps.is_trial) {
    const end = ps.trial_end || ps.expiry_date || null;
    const iso = end ? new Date(end).toISOString() : trialFallbackIso();
    return { kind: 'trial', trialEndIso: iso };
  }
  const active = String(ps.status || '').toUpperCase() === 'ACTIVE';
  if (ps.plan_type === 'annual' || (ps.is_paid && active)) {
    return { kind: 'annual', trialEndIso: null };
  }
  return { kind: 'none', trialEndIso: null };
}

/** Resolve a member's critique plan from the Memberstack cache. */
async function resolveMemberPlan(sb, memberId, _email = null) {
  if (!memberId) return { kind: 'none', trialEndIso: null };
  const { data } = await sb
    .from('ms_members_cache')
    .select('plan_summary')
    .eq('member_id', memberId)
    .maybeSingle();
  return classifyPlan(data?.plan_summary || null);
}

/** Insert an idempotent allowance grant (dup on (account_id, month_key) => no-op). */
async function insertGrant(sb, account, { delta, monthKey, expiresAt, createdBy = 'system' }) {
  const note = `monthly_allowance:${monthKey}`;
  const { data, error } = await sb.from('credit_ledger').insert({
    account_id: account.id,
    delta,
    reason: 'monthly_allowance',
    source_ref: monthKey,
    month_key: monthKey,
    expires_at: expiresAt,
    created_by: createdBy,
    note
  }).select('*').maybeSingle();
  if (error) {
    if (String(error.message || '').includes('duplicate') || error.code === '23505') return null;
    throw new Error(error.message);
  }
  return data;
}

async function ensureAnnualGrant(sb, account, { createdBy = 'system' } = {}) {
  if (account.is_unlimited) return null;
  const n = await planCredits(sb, ANNUAL_PLAN_KEY, 3);
  return insertGrant(sb, account, {
    delta: n,
    monthKey: londonMonthKey(),
    expiresAt: monthEndLondonIso(),
    createdBy
  });
}

async function ensureTrialGrant(sb, account, trialEndIso, { createdBy = 'system' } = {}) {
  if (account.is_unlimited) return null;
  const n = await planCredits(sb, TRIAL_PLAN_KEY, 1);
  return insertGrant(sb, account, {
    delta: n,
    monthKey: TRIAL_MONTH_KEY,
    expiresAt: trialEndIso || trialFallbackIso(),
    createdBy
  });
}

/** Grant the right allowance for a resolved plan (idempotent). */
async function ensureGrantForPlan(sb, account, plan, opts = {}) {
  if (!plan || plan.kind === 'none') return null;
  if (plan.kind === 'annual') return ensureAnnualGrant(sb, account, opts);
  if (plan.kind === 'trial') return ensureTrialGrant(sb, account, plan.trialEndIso, opts);
  return null;
}

/** Resolve plan from the member cache and grant it (used by admin + spend). */
async function ensureGrantForMember(sb, account, opts = {}) {
  if (account.is_unlimited) return null;
  const plan = await resolveMemberPlan(sb, account.memberstack_id, account.email);
  return ensureGrantForPlan(sb, account, plan, opts);
}

/** @deprecated use ensureGrantForPlan / ensureGrantForMember. */
async function ensureMonthlyGrant(sb, account, opts = {}) {
  return ensureAnnualGrant(sb, account, opts);
}

function allowanceForPlanKind(nAnnual, nTrial, kind) {
  if (kind === 'annual') return nAnnual;
  if (kind === 'trial') return nTrial;
  return 0;
}

function allowanceLabel(kind, n) {
  if (kind === 'trial') return `${n} (trial)`;
  if (kind === 'annual') return `${n} / month`;
  return '0';
}

function periodLabel(kind, d = new Date()) {
  if (kind === 'annual') return monthLabelLondon(d);
  if (kind === 'trial') return 'your trial';
  return '';
}

function unlimitedAllowance(account) {
  return {
    limit: null,
    used: 0,
    left: null,
    unlimited: true,
    monthly_left: null,
    purchased_left: 0,
    bonus_left: 0,
    account_id: account.id,
    plan: 'unlimited',
    allowance: null,
    used_this_period: 0,
    remaining: null,
    period_label: 'admin',
    renews_label: null,
    upgrade_url: UPGRADE_URL
  };
}

async function buildAllowance(sb, account, plan) {
  const bal = await balanceOf(sb, account.id);
  const remaining = await monthlyRemaining(sb, account.id);
  const { purchased, bonus } = await remainingBySource(sb, account.id);
  const nAnnual = await planCredits(sb, ANNUAL_PLAN_KEY, 3);
  const nTrial = await planCredits(sb, TRIAL_PLAN_KEY, 1);
  const allowance = allowanceForPlanKind(nAnnual, nTrial, plan.kind);
  const usedThisPeriod = Math.max(0, allowance - remaining);
  return {
    limit: allowance,
    used: usedThisPeriod,
    left: bal,
    unlimited: false,
    monthly_left: remaining,
    purchased_left: purchased,
    bonus_left: bonus,
    account_id: account.id,
    reset_label: nextResetLabel(),
    plan: plan.kind,
    allowance,
    used_this_period: usedThisPeriod,
    remaining,
    period_label: periodLabel(plan.kind),
    renews_label: nextMonthFirstLabel(),
    upgrade_url: UPGRADE_URL
  };
}

async function allowanceFromCredits(sb, memberId, { unlimited = false, email = null, plan = null } = {}) {
  const account = await ensureAccount(sb, {
    memberstackId: memberId,
    email,
    isUnlimited: unlimited
  });
  if (account.is_unlimited || unlimited) return unlimitedAllowance(account);
  const resolved = plan || await resolveMemberPlan(sb, memberId, email);
  await ensureGrantForPlan(sb, account, resolved);
  return buildAllowance(sb, account, resolved);
}

/** Remaining credits from pack_purchase vs promo/admin_grant/refund grants. */
async function remainingBySource(sb, accountId) {
  const { data: grants, error } = await sb
    .from('credit_ledger')
    .select('id, delta, reason, expires_at')
    .eq('account_id', accountId)
    .gt('delta', 0)
    .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString());
  if (error) throw new Error(error.message);

  let purchased = 0;
  let bonus = 0;
  for (const g of grants || []) {
    if (g.reason === 'monthly_allowance') continue;
    const { data: spends } = await sb
      .from('credit_ledger')
      .select('delta')
      .eq('grant_id', g.id)
      .eq('reason', 'critique_used');
    const spent = (spends || []).reduce((s, r) => s + Math.abs(r.delta || 0), 0);
    const left = Math.max(0, g.delta - spent);
    if (g.reason === 'pack_purchase') purchased += left;
    else if (['promo', 'admin_grant', 'refund'].includes(g.reason)) bonus += left;
  }
  return { purchased, bonus };
}

async function monthlyRemaining(sb, accountId) {
  const { data, error } = await sb
    .from('credit_ledger')
    .select('id, delta, reason, expires_at, created_at')
    .eq('account_id', accountId)
    .eq('reason', 'monthly_allowance')
    .gt('expires_at', new Date().toISOString());
  if (error) throw new Error(error.message);
  let grant = 0;
  const grantIds = [];
  for (const g of data || []) {
    grant += g.delta;
    grantIds.push(g.id);
  }
  if (!grantIds.length) return 0;
  const { data: spends } = await sb
    .from('credit_ledger')
    .select('delta, grant_id')
    .eq('account_id', accountId)
    .eq('reason', 'critique_used')
    .in('grant_id', grantIds);
  const spent = (spends || []).reduce((s, r) => s + Math.abs(r.delta || 0), 0);
  return Math.max(0, grant - spent);
}

/** Block if no credits before expensive Opus work. */
async function assertHasCredit(sb, memberId, { unlimited = false, email = null } = {}) {
  const a = await allowanceFromCredits(sb, memberId, { unlimited, email });
  if (a.unlimited) return a;
  if (a.left <= 0) {
    const err = new Error(`No critiques left this month. Your allowance resets on ${a.reset_label}.`);
    err.code = 'NO_CREDITS';
    err.allowance = a;
    throw err;
  }
  return a;
}

/**
 * Spend one credit on completed critique. Prefer soonest-expiring grant.
 * Idempotent on critique id. Uses DB RPC for lock + insert.
 */
async function spendCritiqueCredit(sb, { memberId, critiqueId, email = null, unlimited = false }) {
  const account = await ensureAccount(sb, { memberstackId: memberId, email, isUnlimited: unlimited });
  if (account.is_unlimited || unlimited) return { skipped: true, reason: 'unlimited' };

  await ensureGrantForMember(sb, account);

  const { data, error } = await sb.rpc('credit_spend_for_critique', {
    p_account_id: account.id,
    p_critique_id: String(critiqueId),
    p_created_by: 'system'
  });
  if (error) {
    if (String(error.message || '').includes('NO_CREDITS')) {
      const err = new Error('No credits left');
      err.code = 'NO_CREDITS';
      throw err;
    }
    throw new Error(error.message);
  }
  return data || { spent: true };
}

async function adminGrant(sb, { accountId, delta, reason, note, createdBy, expiresAt = null }) {
  if (!['admin_grant', 'promo', 'refund'].includes(reason)) throw new Error('bad reason');
  if (!Number.isFinite(delta) || delta === 0) throw new Error('delta required');
  const { data, error } = await sb.from('credit_ledger').insert({
    account_id: accountId,
    delta,
    reason,
    note: note || null,
    created_by: createdBy || 'admin',
    expires_at: expiresAt
  }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}

module.exports = {
  ensureAccount,
  balanceOf,
  ensureMonthlyGrant,
  ensureAnnualGrant,
  ensureTrialGrant,
  ensureGrantForPlan,
  ensureGrantForMember,
  resolveMemberPlan,
  classifyPlan,
  planCredits,
  allowanceForPlanKind,
  allowanceLabel,
  allowanceFromCredits,
  assertHasCredit,
  spendCritiqueCredit,
  adminGrant,
  creditsPerMonth,
  londonMonthKey,
  monthEndLondonIso,
  monthLabelLondon,
  nextResetLabel,
  nextMonthFirstLabel,
  ANNUAL_PLAN_KEY,
  TRIAL_PLAN_KEY,
  TRIAL_MONTH_KEY,
  UPGRADE_URL
};
