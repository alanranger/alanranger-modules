/**
 * Top-level Vercel function (NOT under /api/photo-critique/*).
 * Nested photo-critique/[id] catch-all mis-routes sibling paths.
 */
const { getSupabase } = require('../lib/photo-critique/supabase');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../lib/photo-critique/member-auth');
const {
  adminGrant,
  balanceOf,
  ensureMonthlyGrant,
  londonMonthKey
} = require('../lib/photo-critique/credits');

module.exports = async (req, res) => {
  res.setHeader('x-ar-handler', 'pc-admin-credits');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers['x-ar-probe'] === '1') {
    return res.status(200).json({ handler: 'pc-admin-credits', ok: true });
  }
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

    const { data: costRows } = await sb
      .from('critiques')
      .select('cost_pence')
      .eq('status', 'complete')
      .gte('created_at', `${monthKey}-01`);
    summary.api_cost_pence = (costRows || []).reduce((s, r) => s + (Number(r.cost_pence) || 0), 0);

    return res.status(200).json({ accounts: rows, summary, handler: 'pc-admin-credits' });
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
    return res.status(400).json({ error: 'Unknown action' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
