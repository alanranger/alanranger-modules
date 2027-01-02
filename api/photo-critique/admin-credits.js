const { getSupabase } = require('../../lib/photo-critique/supabase');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const {
  adminGrant,
  balanceOf,
  planCredits,
  allowanceLabel,
  allowanceForPlanKind,
  remainingFromGrantRows,
  formatPackExpiry,
  ANNUAL_PLAN_KEY,
  MONTHLY_PLAN_KEY,
  TRIAL_PLAN_KEY,
  londonMonthKey
} = require('../../lib/photo-critique/credits');
const { setArRoute } = require('../../lib/photo-critique/ar-route');
const {
  adminEmailSet,
  fetchTestMemberIds,
  fetchMemberMap,
  isTestMember,
  setTestMemberId
} = require('../../lib/photo-critique/critique-admin');
const {
  fundingSummary,
  fetchMonthSpendGbp,
  fetchTopups,
  USD_GBP_CONFIG_KEY
} = require('../../lib/photo-critique/api-funding');

const HIDDEN_MEMBER_IDS = new Set(['live-scenario-admin']);

/** Trial + annual Academy members (everyone with the tool available). */
async function fetchToolMembers(sb) {
  const byId = new Map();
  const add = (rows, plan) => {
    for (const m of rows || []) {
      if (!m.member_id || HIDDEN_MEMBER_IDS.has(m.member_id)) continue;
      if (!byId.has(m.member_id)) byId.set(m.member_id, { member_id: m.member_id, name: m.name, email: m.email, plan });
    }
  };
  const cols = 'member_id, name, email, plan_summary';
  const { data: trials } = await sb.from('ms_members_cache').select(cols).contains('plan_summary', { is_trial: true });
  add(trials, 'trial');
  const { data: annual } = await sb.from('ms_members_cache').select(cols).contains('plan_summary', { plan_type: 'annual' });
  add(annual, 'annual');
  const { data: monthly } = await sb.from('ms_members_cache').select(cols).contains('plan_summary', { plan_type: 'monthly' });
  add(monthly, 'monthly');
  return byId;
}

/** Used-this-month + last-critique maps, keyed by member_id. */
async function fetchCritiqueActivity(sb, monthKey) {
  const used = new Map();
  const last = new Map();
  const { data } = await sb.from('critiques').select('member_id, status, created_at');
  for (const r of data || []) {
    if (!r.member_id) continue;
    if (!last.has(r.member_id) || r.created_at > last.get(r.member_id)) last.set(r.member_id, r.created_at);
    if (r.status === 'complete' && String(r.created_at || '').slice(0, 7) === monthKey) {
      used.set(r.member_id, (used.get(r.member_id) || 0) + 1);
    }
  }
  return { used, last };
}

async function fetchLedgersForAccounts(sb, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const { data, error } = await sb
      .from('credit_ledger')
      .select('id, account_id, delta, reason, source_ref, expires_at, created_at, created_by, note, grant_id')
      .in('account_id', chunk);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
  }
  return out;
}

function ledgerByAccount(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.account_id)) map.set(r.account_id, []);
    map.get(r.account_id).push(r);
  }
  return map;
}

function accountRow({ account, member, allowance, allowanceLbl, used, lastAt, balance, isTest, purchasedLeft = 0, packExpiresLabel = null }) {
  const unlimited = !!(account && account.is_unlimited);
  const plan = member?.plan || (account ? 'none' : null);
  return {
    id: account ? account.id : null,
    memberstack_id: (account && account.memberstack_id) || (member && member.member_id) || null,
    email: (account && account.email) || (member && member.email) || null,
    name: member ? member.name : null,
    plan,
    purchased_left: purchasedLeft,
    pack_expires_label: packExpiresLabel,
    is_test: !!isTest,
    is_unlimited: unlimited,
    allowance: unlimited ? null : allowance,
    allowance_label: unlimited ? '∞' : allowanceLbl,
    used_this_month: used,
    balance: unlimited ? null : balance,
    last_critique_at: lastAt || null,
    has_account: !!account,
    by_reason: account ? account.by_reason : {},
    ledger: account ? account.ledger : []
  };
}

module.exports = async (req, res) => {
  setArRoute(res, 'api/photo-critique/admin-credits.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 403).json({ error: auth.error || 'Admin required' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  if (req.method === 'GET') {
    if (String(req.query?.funding_only || '') === '1') {
      const funding = await fundingSummary(sb, { importInvoices: true }).catch(() => null);
      return res.status(200).json({ funding });
    }
    const accountId = req.query?.account_id || null;
    const { data: accounts, error } = await sb
      .from('credit_accounts')
      .select('id, memberstack_id, email, is_unlimited, created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ error: error.message });

    const nAnnual = await planCredits(sb, ANNUAL_PLAN_KEY);
    const nMonthly = await planCredits(sb, MONTHLY_PLAN_KEY);
    const nTrial = await planCredits(sb, TRIAL_PLAN_KEY);
    const allowOf = (plan) => allowanceForPlanKind(nAnnual, nMonthly, nTrial, plan);
    const labelOf = (plan) => allowanceLabel(plan, allowOf(plan));
    const monthKey = londonMonthKey();
    const activity = await fetchCritiqueActivity(sb, monthKey);
    const members = await fetchToolMembers(sb);
    const admins = adminEmailSet();
    const testIds = await fetchTestMemberIds(sb);
    const testOf = (memberId, email) => isTestMember(memberId, email, admins, testIds);

    // Enrich real credit_accounts from one batched ledger dump (no per-row writes or RPCs).
    const visible = (accounts || []).filter((a) => !HIDDEN_MEMBER_IDS.has(a.memberstack_id));
    const visibleIds = visible.map((a) => a.id);
    const ledgerAll = visibleIds.length ? await fetchLedgersForAccounts(sb, visibleIds) : [];
    const ledgerMap = ledgerByAccount(ledgerAll);
    const nowIso = new Date().toISOString();
    const accountByMember = new Map();
    const rows = [];
    for (const a of visible) {
      const ledgerRows = ledgerMap.get(a.id) || [];
      ledgerRows.sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')));
      const previewN = accountId && accountId === a.id ? 100 : 8;
      const ledger = ledgerRows.slice(0, previewN);
      const byReason = {};
      let balanceSum = 0;
      for (const L of ledgerRows) {
        byReason[L.reason] = (byReason[L.reason] || 0) + L.delta;
        balanceSum += Number(L.delta) || 0;
      }
      const member = members.get(a.memberstack_id) || { plan: 'none' };
      const used = activity.used.get(a.memberstack_id) || 0;
      let purchasedLeft = 0;
      let packExpiresLabel = null;
      if (!a.is_unlimited) {
        const grants = ledgerRows.filter((r) => Number(r.delta) > 0 && (!r.expires_at || r.expires_at > nowIso));
        const src = remainingFromGrantRows(grants, ledgerRows);
        purchasedLeft = src.purchased;
        packExpiresLabel = formatPackExpiry(src.packExpiresAt);
      }
      const planKind = member.plan || 'none';
      const row = accountRow({
        account: { ...a, by_reason: byReason, ledger },
        member, allowance: allowOf(planKind), allowanceLbl: labelOf(planKind),
        used, lastAt: activity.last.get(a.memberstack_id),
        balance: a.is_unlimited ? null : balanceSum,
        isTest: testOf(a.memberstack_id, a.email || member?.email),
        purchasedLeft, packExpiresLabel
      });
      rows.push(row);
      if (a.memberstack_id) accountByMember.set(a.memberstack_id, row);
    }

    // Add trial/annual members who have no credit_account row yet (read-only).
    for (const [memberId, member] of members.entries()) {
      if (accountByMember.has(memberId)) continue;
      const used = activity.used.get(memberId) || 0;
      const allowance = allowOf(member.plan);
      rows.push(accountRow({
        account: null, member, allowance, allowanceLbl: labelOf(member.plan),
        used, lastAt: activity.last.get(memberId), balance: Math.max(0, allowance - used),
        isTest: testOf(memberId, member.email)
      }));
    }

    const { data: monthRows } = await sb
      .from('credit_ledger')
      .select('delta, reason, created_at')
      .gte('created_at', `${monthKey}-01`);
    const summary = { granted: 0, used: 0, expired: 0, month_key: monthKey };
    for (const r of monthRows || []) {
      if (r.reason === 'monthly_allowance' || r.reason === 'admin_grant' || r.reason === 'promo') {
        summary.granted += Math.max(0, r.delta);
      }
      if (r.reason === 'critique_used') summary.used += Math.abs(r.delta);
      if (r.reason === 'expiry') summary.expired += Math.abs(r.delta);
    }

    const monthStart = `${monthKey}-01`;
    const { data: costRows } = await sb
      .from('critiques')
      .select('cost_pence, status, intention_source, member_id, source')
      .gte('created_at', monthStart);

    const logSpend = await fetchMonthSpendGbp(sb, monthKey).catch(() => null);

    // Emails for cost rows so we can split test spend from the (all-inclusive) total.
    const costMemberMap = await fetchMemberMap(sb, (costRows || []).map((r) => r.member_id));
    const costIsTest = (r) => r.source === 'test_batch' || r.source === 'rules_test'
      || testOf(r.member_id, (costMemberMap.get(r.member_id) || {}).email);

    let completePence = 0;
    let testCompletePence = 0;
    let unfinishedPence = 0;
    let completeN = 0;
    let unfinishedN = 0;
    let routeAPence = 0;
    let routeACount = 0;
    let routeBPence = 0;
    let routeBCount = 0;
    for (const r of costRows || []) {
      const p = Number(r.cost_pence) || 0;
      if (r.status === 'complete') {
        completePence += p;
        if (costIsTest(r)) testCompletePence += p;
        completeN += 1;
        const src = String(r.intention_source || '');
        if (src.startsWith('own')) {
          routeAPence += p;
          routeACount += 1;
        } else if (src.startsWith('suggested')) {
          routeBPence += p;
          routeBCount += 1;
        }
      } else {
        unfinishedPence += p;
        unfinishedN += 1;
      }
    }

    if (logSpend) {
      summary.api_cost_pence = logSpend.api_cost_pence;
      summary.api_cost_pounds = Math.round(logSpend.api_cost_pence * 100) / 100;
      summary.api_cost_tests_pence = logSpend.api_cost_tests_pence;
      summary.api_cost_tests_pounds = Math.round(logSpend.api_cost_tests_pence * 100) / 100;
    } else {
      summary.api_cost_pence = Math.round(completePence * 100) / 100;
      summary.api_cost_pounds = Math.round(completePence) / 100;
      summary.api_cost_tests_pence = Math.round(testCompletePence * 100) / 100;
      summary.api_cost_tests_pounds = Math.round(testCompletePence) / 100;
    }
    summary.completed_count = completeN;
    summary.avg_cost_pence = completeN ? Math.round((completePence / completeN) * 100) / 100 : 0;
    summary.avg_cost_pounds = Math.round(summary.avg_cost_pence) / 100;
    summary.avg_route_a_pounds = routeACount ? Math.round(routeAPence / routeACount) / 100 : 0;
    summary.avg_route_b_pounds = routeBCount ? Math.round(routeBPence / routeBCount) / 100 : 0;
    summary.unfinished_cost_pence = Math.round(unfinishedPence * 100) / 100;
    summary.unfinished_cost_pounds = Math.round(unfinishedPence) / 100;
    summary.unfinished_count = unfinishedN;
    summary.month_spend_pence = Math.round((completePence + unfinishedPence) * 100) / 100;
    summary.month_spend_pounds = Math.round(completePence + unfinishedPence) / 100;

    const { data: budgetRow } = await sb
      .from('academy_config')
      .select('key, value_int, value_text')
      .eq('key', 'critique_monthly_api_budget_pence')
      .maybeSingle();
    const budgetPence = budgetRow?.value_int != null ? Number(budgetRow.value_int) : null;
    summary.budget_pence = Number.isFinite(budgetPence) ? budgetPence : null;
    summary.budget_pounds = summary.budget_pence != null ? Math.round(summary.budget_pence) / 100 : null;
    if (summary.budget_pence != null) {
      summary.budget_left_pence = Math.round((summary.budget_pence - summary.month_spend_pence) * 100) / 100;
      summary.budget_left_pounds = Math.round(summary.budget_left_pence) / 100;
      summary.budget_used_pct = summary.budget_pence > 0
        ? Math.round((summary.month_spend_pence / summary.budget_pence) * 1000) / 10
        : 0;
    } else {
      summary.budget_left_pence = null;
      summary.budget_left_pounds = null;
      summary.budget_used_pct = null;
    }

    const funding = await fundingSummary(sb).catch(() => null);

    return res.status(200).json({ accounts: rows, summary, funding });
  }

  if (req.method === 'POST') {
    const body = readBody(req);
    if (body.action === 'add_credits') {
      const accountId = body.account_id;
      const delta = Number(body.delta);
      const reason = body.reason || 'admin_grant';
      const note = body.note || null;
      if (!accountId || !Number.isFinite(delta) || delta === 0) {
        return res.status(400).json({ error: 'account_id and non-zero delta required' });
      }
      try {
        const row = await adminGrant(sb, {
          accountId,
          delta,
          reason,
          note,
          createdBy: auth.email || 'admin'
        });
        const balance = await balanceOf(sb, accountId);
        return res.status(200).json({ row, balance });
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    }
    if (body.action === 'set_unlimited') {
      const { error } = await sb
        .from('credit_accounts')
        .update({ is_unlimited: !!body.is_unlimited })
        .eq('id', body.account_id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ ok: true });
    }
    if (body.action === 'set_test_account') {
      const memberId = String(body.memberstack_id || '').trim();
      if (!memberId) return res.status(400).json({ error: 'memberstack_id required' });
      try {
        const ids = await setTestMemberId(sb, memberId, !!body.is_test);
        return res.status(200).json({ ok: true, is_test: !!body.is_test, test_member_ids: ids });
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    }
    if (body.action === 'add_api_topup') {
      const paidOn = String(body.paid_on || '').trim();
      const receiptNo = String(body.receipt_no || '').trim();
      const creditUsd = Number(body.credit_usd);
      const vatUsd = Number(body.vat_usd);
      if (!paidOn || !receiptNo || !Number.isFinite(creditUsd) || creditUsd <= 0) {
        return res.status(400).json({ error: 'paid_on, receipt_no and credit_usd required' });
      }
      const vat = Number.isFinite(vatUsd) ? vatUsd : 0;
      const total = Math.round((creditUsd + vat) * 100) / 100;
      const { data, error } = await sb.from('api_topups').insert({
        paid_on: paidOn,
        receipt_no: receiptNo,
        credit_usd: creditUsd,
        vat_usd: vat,
        total_usd: total,
        note: body.note || null
      }).select('*').single();
      if (error) return res.status(400).json({ error: error.message });
      const funding = await fundingSummary(sb);
      return res.status(200).json({ row: data, funding });
    }
    if (body.action === 'delete_api_topup') {
      const id = String(body.id || '').trim();
      if (!id) return res.status(400).json({ error: 'id required' });
      const { error } = await sb.from('api_topups').delete().eq('id', id);
      if (error) return res.status(400).json({ error: error.message });
      const funding = await fundingSummary(sb);
      return res.status(200).json({ ok: true, funding });
    }
    if (body.action === 'set_usd_gbp_rate') {
      const rate = Number(body.usd_gbp_rate);
      if (!Number.isFinite(rate) || rate <= 0 || rate > 2) {
        return res.status(400).json({ error: 'usd_gbp_rate must be between 0 and 2' });
      }
      const row = {
        key: USD_GBP_CONFIG_KEY,
        value_text: String(rate),
        description: 'USD to GBP rate for admin API funding tiles',
        updated_at: new Date().toISOString()
      };
      const { error } = await sb.from('academy_config').upsert(row, { onConflict: 'key' });
      if (error) return res.status(500).json({ error: error.message });
      const funding = await fundingSummary(sb);
      return res.status(200).json({ ok: true, usd_gbp_rate: rate, funding });
    }
    if (body.action === 'set_monthly_budget') {
      const pounds = Number(body.budget_pounds);
      if (!Number.isFinite(pounds) || pounds < 0) {
        return res.status(400).json({ error: 'budget_pounds must be a non-negative number' });
      }
      const pence = Math.round(pounds * 100);
      const row = {
        key: 'critique_monthly_api_budget_pence',
        value_int: pence,
        value_text: String(pounds),
        description: 'Monthly Anthropic API budget for photo critiques (£), stored as pence',
        updated_at: new Date().toISOString()
      };
      const { error } = await sb.from('academy_config').upsert(row, { onConflict: 'key' });
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({
        ok: true,
        budget_pence: pence,
        budget_pounds: Math.round(pence) / 100
      });
    }
    return res.status(400).json({ error: 'Unknown action' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
