/** Credits ledger for Photo Critique (plan-aware: annual from credit_plans, trial 1 one-off). */

const { DASHBOARD_URL } = require('../site-urls');
const { PRICING, classifyConnections, pickPreferredConnection, isProtectedAccount } = require('../academy-pricing');
const { flagDoublePlan } = require('../academy-monthly-offer');

const ANNUAL_PLAN_KEY = 'academy_annual';
const MONTHLY_PLAN_KEY = 'academy_monthly';
const TRIAL_PLAN_KEY = 'academy_trial';
const TRIAL_MONTH_KEY = 'trial'; // reused month_key slot => one trial grant per account
const MS_TRIAL_PLAN_ID = PRICING.memberstack.trialPlanId;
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

/** Credits for a data-driven plan row. Null if missing — never invent a figure. */
async function planCredits(sb, planKey) {
  const { data, error } = await sb
    .from('credit_plans')
    .select('credits_per_month, credits')
    .eq('plan_key', planKey)
    .eq('active', true)
    .maybeSingle();
  if (error) {
    console.error('[credits] credit_plans read failed', planKey, error.message);
    return null;
  }
  const n = data?.credits_per_month ?? data?.credits;
  if (!Number.isFinite(Number(n))) {
    console.error('[credits] credit_plans missing figure', planKey);
    return null;
  }
  return Number(n);
}

/** Legacy helper: the standard annual monthly allowance (null if the plan row is missing). */
async function creditsPerMonth(sb) {
  return planCredits(sb, ANNUAL_PLAN_KEY);
}

/** Build ms_members_cache.plan_summary from a Memberstack member object. */
function planSummaryFromMember(member) {
  const email = String(member?.auth?.email || member?.email || '').toLowerCase() || null;
  const memberId = member?.id || member?.memberId || null;
  const planSummary = {
    plan_id: null,
    plan_name: null,
    status: member?.status || 'unknown',
    trial_end: null,
    is_trial: false,
    is_paid: false,
    plan_type: null,
    double_plan: false
  };
  const plans = Array.isArray(member?.planConnections) ? member.planConnections : [];
  const classed = classifyConnections(plans, { email, memberId });
  const active = pickPreferredConnection(plans, classed);
  if (!active) return planSummary;
  planSummary.plan_id = active.planId || active.id || null;
  planSummary.plan_name = active.planName || active.name || null;
  planSummary.status = active.status || planSummary.status;
  planSummary.trial_end = active.trialEnd || null;
  if (isProtectedAccount({ email, memberId })) return planSummary;
  planSummary.plan_type = classed.plan_type;
  planSummary.double_plan = !!classed.double_plan;
  planSummary.is_trial = classed.plan_type === 'trial';
  planSummary.is_paid = classed.plan_type === 'annual' || classed.plan_type === 'monthly';
  return planSummary;
}

/** If cache is missing or disagrees with the live member, upsert plan_summary. */
async function syncPlanCacheIfNeeded(sb, memberId, member) {
  if (!sb || !memberId || !member) return;
  if (String(memberId).startsWith('demo_')) return;
  const live = planSummaryFromMember(member);
  const liveKind = classifyPlan(live).kind;
  const { data } = await sb
    .from('ms_members_cache')
    .select('plan_summary')
    .eq('member_id', memberId)
    .maybeSingle();
  const cachedKind = classifyPlan(data?.plan_summary || null).kind;
  if (data && cachedKind === liveKind) return;
  const email = String(member.auth?.email || member.email || '').toLowerCase() || null;
  await sb.from('ms_members_cache').upsert({
    member_id: memberId,
    email,
    plan_summary: live,
    updated_at: new Date().toISOString()
  }, { onConflict: 'member_id' });
  if (live.double_plan) {
    await flagDoublePlan(sb, memberId, { plan_id: live.plan_id, plan_type: live.plan_type });
  }
}

function memberHasPlanConnections(member) {
  return Array.isArray(member?.planConnections) && member.planConnections.length > 0;
}

/**
 * Sync ms_members_cache on allowance reads. Uses the verified Memberstack member when
 * planConnections are present; otherwise retrieves once only if cache is missing or none.
 */
async function syncPlanCacheForRead(sb, memberId, member) {
  if (!sb || !memberId) return;
  if (String(memberId).startsWith('demo_')) return;
  if (member && memberHasPlanConnections(member)) {
    await syncPlanCacheIfNeeded(sb, memberId, member);
    return;
  }
  const { data } = await sb
    .from('ms_members_cache')
    .select('plan_summary')
    .eq('member_id', memberId)
    .maybeSingle();
  const cachedKind = classifyPlan(data?.plan_summary || null).kind;
  if (cachedKind !== 'none') return;
  if (!process.env.MEMBERSTACK_SECRET_KEY) return;
  const memberstackAdmin = require('@memberstack/admin');
  const ms = memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
  const { data: live } = await ms.members.retrieve({ id: memberId });
  if (live?.id) await syncPlanCacheIfNeeded(sb, memberId, live);
}

/** Map a Memberstack plan_summary to a critique plan. */
function classifyPlan(ps) {
  if (!ps) return { kind: 'none', trialEndIso: null };
  if (ps.plan_type === 'trial' || ps.is_trial) {
    const end = ps.trial_end || ps.expiry_date || null;
    const iso = end ? new Date(end).toISOString() : trialFallbackIso();
    return { kind: 'trial', trialEndIso: iso };
  }
  if (ps.plan_type === 'annual') return { kind: 'annual', trialEndIso: null };
  if (ps.plan_type === 'monthly') return { kind: 'monthly', trialEndIso: null };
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
  const n = await planCredits(sb, ANNUAL_PLAN_KEY);
  if (!n) return null;
  return insertGrant(sb, account, {
    delta: n,
    monthKey: londonMonthKey(),
    expiresAt: monthEndLondonIso(),
    createdBy
  });
}

async function ensureMonthlyGrant(sb, account, { createdBy = 'system' } = {}) {
  if (account.is_unlimited) return null;
  const n = await planCredits(sb, MONTHLY_PLAN_KEY);
  if (!n) return null;
  return insertGrant(sb, account, {
    delta: n,
    monthKey: londonMonthKey(),
    expiresAt: monthEndLondonIso(),
    createdBy
  });
}

async function ensureTrialGrant(sb, account, trialEndIso, { createdBy = 'system' } = {}) {
  if (account.is_unlimited) return null;
  const n = await planCredits(sb, TRIAL_PLAN_KEY);
  if (!n) return null;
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
  if (plan.kind === 'monthly') return ensureMonthlyGrant(sb, account, opts);
  if (plan.kind === 'trial') return ensureTrialGrant(sb, account, plan.trialEndIso, opts);
  return null;
}

/** Resolve plan from the member cache and grant it (used by admin + spend). */
async function ensureGrantForMember(sb, account, opts = {}) {
  if (account.is_unlimited) return null;
  const plan = await resolveMemberPlan(sb, account.memberstack_id, account.email);
  return ensureGrantForPlan(sb, account, plan, opts);
}

function allowanceForPlanKind(nAnnual, nMonthly, nTrial, kind) {
  if (kind === 'annual') return nAnnual;
  if (kind === 'monthly') return nMonthly;
  if (kind === 'trial') return nTrial;
  return 0;
}

function allowanceLabel(kind, n) {
  if (kind === 'trial') return `${n} (trial)`;
  if (kind === 'annual' || kind === 'monthly') return `${n} / month`;
  return '0';
}

function periodLabel(kind, d = new Date()) {
  if (kind === 'annual' || kind === 'monthly') return monthLabelLondon(d);
  if (kind === 'trial') return 'your trial';
  return '';
}

const PACK_RULES_DENY = Object.freeze({ can_buy_packs: false, can_use_packs: false });

function packRulesFromRow(row) {
  if (!row) return { ...PACK_RULES_DENY };
  return {
    can_buy_packs: !!row.can_buy_packs,
    can_use_packs: !!row.can_use_packs
  };
}

/** Pack buy/use flags for a resolved plan kind — defaults deny if the DB row is missing. */
async function packRulesFor(sb, planKind) {
  if (!planKind) {
    console.error('[credits] packRulesFor missing planKind');
    return { ...PACK_RULES_DENY };
  }
  const { data, error } = await sb
    .from('credit_plans')
    .select('can_buy_packs, can_use_packs')
    .eq('plan_kind', planKind)
    .maybeSingle();
  if (error) {
    console.error('[credits] pack rules read failed', planKind, error.message);
    return { ...PACK_RULES_DENY };
  }
  if (!data) {
    console.error('[credits] pack rules missing row', planKind);
    return { ...PACK_RULES_DENY };
  }
  return packRulesFromRow(data);
}

function formatPackExpiry(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function unlimitedAllowance(account, packRules = PACK_RULES_DENY) {
  return {
    limit: null,
    used: 0,
    left: null,
    unlimited: true,
    monthly_left: null,
    purchased_left: 0,
    purchased_paused: false,
    can_buy_packs: !!packRules.can_buy_packs,
    can_use_packs: !!packRules.can_use_packs,
    pack_expires_at: null,
    pack_expires_label: null,
    bonus_left: 0,
    account_id: account.id,
    plan: 'unlimited',
    allowance: null,
    used_this_period: 0,
    remaining: null,
    period_label: 'admin',
    renews_label: null,
    upgrade_url: UPGRADE_URL,
    annual_allowance: null
  };
}

async function buildAllowance(sb, account, plan) {
  const remaining = await monthlyRemaining(sb, account.id);
  const { purchased, bonus, packExpiresAt } = await remainingBySource(sb, account.id);
  const nAnnual = await planCredits(sb, ANNUAL_PLAN_KEY);
  const nMonthly = await planCredits(sb, MONTHLY_PLAN_KEY);
  const nTrial = await planCredits(sb, TRIAL_PLAN_KEY);
  const allowance = allowanceForPlanKind(nAnnual, nMonthly, nTrial, plan.kind);
  const usedThisPeriod = Number.isFinite(allowance) ? Math.max(0, allowance - remaining) : 0;
  const packRules = await packRulesFor(sb, plan.kind);
  const usablePacks = packRules.can_use_packs ? purchased : 0;
  const left = remaining + usablePacks + bonus;
  return {
    limit: allowance,
    used: usedThisPeriod,
    left,
    unlimited: false,
    monthly_left: remaining,
    purchased_left: purchased,
    purchased_paused: !packRules.can_use_packs && purchased > 0,
    can_buy_packs: packRules.can_buy_packs,
    can_use_packs: packRules.can_use_packs,
    pack_expires_at: packExpiresAt,
    pack_expires_label: formatPackExpiry(packExpiresAt),
    bonus_left: bonus,
    account_id: account.id,
    reset_label: nextResetLabel(),
    plan: plan.kind,
    allowance,
    used_this_period: usedThisPeriod,
    remaining,
    period_label: periodLabel(plan.kind),
    renews_label: nextMonthFirstLabel(),
    upgrade_url: UPGRADE_URL,
    annual_allowance: nAnnual
  };
}

async function allowanceFromCredits(sb, memberId, { unlimited = false, email = null, plan = null, member = null } = {}) {
  const account = await ensureAccount(sb, {
    memberstackId: memberId,
    email,
    isUnlimited: unlimited
  });
  if (!plan) await syncPlanCacheForRead(sb, memberId, member);
  if (account.is_unlimited || unlimited) {
    const resolved = plan || await resolveMemberPlan(sb, memberId, email);
    const packRules = await packRulesFor(sb, resolved.kind);
    return unlimitedAllowance(account, packRules);
  }
  const resolved = plan || await resolveMemberPlan(sb, memberId, email);
  await ensureGrantForPlan(sb, account, resolved);
  return buildAllowance(sb, account, resolved);
}

function remainingFromGrantRows(grants, spends) {
  const spentBy = {};
  for (const s of spends || []) {
    if (!s.grant_id) continue;
    if (s.reason && s.reason !== 'critique_used') continue;
    if (Number(s.delta) > 0) continue;
    spentBy[s.grant_id] = (spentBy[s.grant_id] || 0) + Math.abs(Number(s.delta) || 0);
  }
  let purchased = 0;
  let bonus = 0;
  let packExpiresAt = null;
  for (const g of grants || []) {
    if (g.reason === 'monthly_allowance') continue;
    const left = Math.max(0, Number(g.delta) - (spentBy[g.id] || 0));
    if (g.reason === 'pack_purchase') {
      purchased += left;
      if (left > 0 && g.expires_at) {
        if (!packExpiresAt || g.expires_at < packExpiresAt) packExpiresAt = g.expires_at;
      }
    } else if (['promo', 'admin_grant', 'refund', 'demo_invite'].includes(g.reason)) bonus += left;
  }
  return { purchased, bonus, packExpiresAt };
}

/** Remaining credits from pack_purchase vs promo/admin_grant/refund grants. */
async function remainingBySource(sb, accountId) {
  const nowIso = new Date().toISOString();
  const { data: grants, error } = await sb
    .from('credit_ledger')
    .select('id, delta, reason, expires_at')
    .eq('account_id', accountId)
    .gt('delta', 0)
    .or('expires_at.is.null,expires_at.gt.' + nowIso);
  if (error) throw new Error(error.message);
  const list = (grants || []).filter((g) => g.reason !== 'monthly_allowance');
  if (!list.length) return { purchased: 0, bonus: 0, packExpiresAt: null };
  const { data: spends } = await sb
    .from('credit_ledger')
    .select('grant_id, delta')
    .eq('reason', 'critique_used')
    .in('grant_id', list.map((g) => g.id));
  return remainingFromGrantRows(list, spends);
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
async function assertHasCredit(sb, memberId, { unlimited = false, email = null, member = null } = {}) {
  await syncPlanCacheIfNeeded(sb, memberId, member);
  const a = await allowanceFromCredits(sb, memberId, { unlimited, email });
  if (a.unlimited) return a;
  if (a.left <= 0) {
    const demo = String(memberId || '').startsWith('demo_');
    const err = new Error(
      demo
        ? "You've used your demo"
        : (a.plan === 'annual' || a.plan === 'monthly')
          ? `No critiques left this month. Your allowance resets on ${a.reset_label}.`
          : 'No critiques left. Pack critiques are yours to use, with or without a membership.'
    );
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
async function spendCritiqueCredit(sb, { memberId, critiqueId, email = null, unlimited = false, member = null }) {
  await syncPlanCacheIfNeeded(sb, memberId, member);
  const account = await ensureAccount(sb, { memberstackId: memberId, email, isUnlimited: unlimited });
  if (account.is_unlimited || unlimited) return { skipped: true, reason: 'unlimited' };

  const plan = await resolveMemberPlan(sb, account.memberstack_id, account.email);
  await ensureGrantForPlan(sb, account, plan);
  const packRules = await packRulesFor(sb, plan.kind);

  const { data, error } = await sb.rpc('credit_spend_for_critique', {
    p_account_id: account.id,
    p_critique_id: String(critiqueId),
    p_created_by: 'system',
    p_allow_packs: packRules.can_use_packs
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
  ensureMonthlyGrant,
  ensureTrialGrant,
  ensureGrantForPlan,
  ensureGrantForMember,
  resolveMemberPlan,
  classifyPlan,
  planSummaryFromMember,
  syncPlanCacheIfNeeded,
  syncPlanCacheForRead,
  formatPackExpiry,
  packRulesFor,
  packRulesFromRow,
  PACK_RULES_DENY,
  planCredits,
  allowanceForPlanKind,
  allowanceLabel,
  allowanceFromCredits,
  assertHasCredit,
  spendCritiqueCredit,
  remainingBySource,
  remainingFromGrantRows,
  monthlyRemaining,
  adminGrant,
  creditsPerMonth,
  londonMonthKey,
  monthEndLondonIso,
  monthLabelLondon,
  nextResetLabel,
  nextMonthFirstLabel,
  ANNUAL_PLAN_KEY,
  MONTHLY_PLAN_KEY,
  TRIAL_PLAN_KEY,
  TRIAL_MONTH_KEY,
  UPGRADE_URL
};
