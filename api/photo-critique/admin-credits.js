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
  ensureMonthlyGrant,
  londonMonthKey
} = require('../../lib/photo-critique/credits');
const { setArRoute } = require('../../lib/photo-critique/ar-route');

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
    const accountId = req.query?.account_id || null;
    const { data: accounts, error } = await sb
      .from('credit_accounts')
      .select('id, memberstack_id, email, is_unlimited, created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ error: error.message });

    const rows = [];
    for (const a of accounts || []) {
      if (!a.is_unlimited) await ensureMonthlyGrant(sb, a);
      const balance = a.is_unlimited ? null : await balanceOf(sb, a.id);
      const { data: ledger } = await sb
        .from('credit_ledger')
        .select('id, delta, reason, source_ref, expires_at, created_at, created_by, note, grant_id')
        .eq('account_id', a.id)
        .order('created_at', { ascending: false })
        .limit(accountId && accountId === a.id ? 100 : 8);
      const byReason = {};
      for (const L of ledger || []) {
        byReason[L.reason] = (byReason[L.reason] || 0) + L.delta;
      }
      rows.push({
        ...a,
        balance,
        by_reason: byReason,
        ledger: ledger || []
      });
    }

    const monthKey = londonMonthKey();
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
      .select('cost_pence, status, intention_source')
      .gte('created_at', monthStart);

    let completePence = 0;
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

    summary.api_cost_pence = Math.round(completePence * 100) / 100;
    summary.api_cost_pounds = Math.round(completePence) / 100;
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

    return res.status(200).json({ accounts: rows, summary });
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
