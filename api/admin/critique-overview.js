const { getSupabase } = require('../../lib/photo-critique/supabase');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');
const { londonMonthKey } = require('../../lib/photo-critique/credits');

module.exports = async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 403).json({ error: auth.error || 'Admin required' });
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const monthKey = londonMonthKey();
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const { data: rows, error } = await sb
    .from('critiques')
    .select('member_id, status, created_at, cost_pence, member_feedback, critique_reviews(id)')
    .limit(2000);
  if (error) return res.status(500).json({ error: error.message });

  let monthCount = 0;
  let monthPence = 0;
  let notReallyWaiting = 0;
  const usersLast30 = new Set();
  for (const r of rows || []) {
    const reviewed = r.critique_reviews && (Array.isArray(r.critique_reviews) ? r.critique_reviews.length : true);
    if (r.status === 'complete') {
      if (String(r.created_at || '').slice(0, 7) === monthKey) {
        monthCount += 1;
        monthPence += Number(r.cost_pence) || 0;
      }
      if (r.created_at >= since30 && r.member_id) usersLast30.add(r.member_id);
    }
    if (r.member_feedback === 'not_really' && !reviewed) notReallyWaiting += 1;
  }

  return res.status(200).json({
    month_key: monthKey,
    critiques_this_month: monthCount,
    cost_this_month_pounds: Math.round(monthPence) / 100,
    members_using_30d: usersLast30.size,
    not_really_waiting: notReallyWaiting
  });
};
