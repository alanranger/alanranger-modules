/** Credits ledger for Photo Critique (replaces monthly counter). */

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

async function creditsPerMonth(sb) {
  const { data } = await sb
    .from('credit_plans')
    .select('credits_per_month')
    .eq('plan_key', 'academy_member_default')
    .eq('active', true)
    .maybeSingle();
  return data?.credits_per_month ?? 5;
}

async function ensureMonthlyGrant(sb, account, { createdBy = 'system' } = {}) {
  if (account.is_unlimited) return null;
  const n = await creditsPerMonth(sb);
  const expires_at = monthEndLondonIso();
  const note = `monthly_allowance:${londonMonthKey()}`;
  const { data, error } = await sb.from('credit_ledger').insert({
    account_id: account.id,
    delta: n,
    reason: 'monthly_allowance',
    source_ref: londonMonthKey(),
    month_key: londonMonthKey(),
    expires_at,
    created_by: createdBy,
    note
  }).select('*').maybeSingle();
  if (error) {
    // unique violation = already granted this month
    if (String(error.message || '').includes('duplicate') || error.code === '23505') return null;
    throw new Error(error.message);
  }
  return data;
}

async function allowanceFromCredits(sb, memberId, { unlimited = false, email = null } = {}) {
  const account = await ensureAccount(sb, {
    memberstackId: memberId,
    email,
    isUnlimited: unlimited
  });
  if (account.is_unlimited || unlimited) {
    return {
      limit: null,
      used: 0,
      left: null,
      unlimited: true,
      monthly_left: null,
      purchased_left: 0,
      bonus_left: 0,
      account_id: account.id
    };
  }
  await ensureMonthlyGrant(sb, account);
  const bal = await balanceOf(sb, account.id);
  const monthly = await monthlyRemaining(sb, account.id);
  const { purchased, bonus } = await remainingBySource(sb, account.id);
  const limit = await creditsPerMonth(sb);
  return {
    limit,
    used: Math.max(0, limit - monthly),
    left: bal,
    unlimited: false,
    monthly_left: monthly,
    purchased_left: purchased,
    bonus_left: bonus,
    account_id: account.id,
    reset_label: nextResetLabel()
  };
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

function nextResetLabel(d = new Date()) {
  const key = londonMonthKey(d);
  const [y, m] = key.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)); // first of next month
  return next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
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

  await ensureMonthlyGrant(sb, account);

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
  allowanceFromCredits,
  assertHasCredit,
  spendCritiqueCredit,
  adminGrant,
  creditsPerMonth,
  londonMonthKey,
  monthEndLondonIso,
  nextResetLabel
};
