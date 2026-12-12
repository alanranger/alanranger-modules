const { getSupabase } = require('../../lib/photo-critique/supabase');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');
const { londonMonthKey } = require('../../lib/photo-critique/credits');
const {
  adminEmailSet,
  fetchTestMemberIds,
  fetchMemberMap,
  isTestMember,
  isPlaywrightTestMember
} = require('../../lib/photo-critique/critique-admin');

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
    .select('member_id, source, status, created_at, cost_pence, member_feedback, critique_reviews(id)')
    .limit(2000);
  if (error) return res.status(500).json({ error: error.message });

  // Test accounts (admin emails, seeded test ids, smoke) are excluded from the
  // real-member tiles below, but still count towards monthly cost (req 4).
  const admins = adminEmailSet();
  const testIds = await fetchTestMemberIds(sb);
  const memberMap = await fetchMemberMap(sb, (rows || []).map((r) => r.member_id));
  const isTest = (r) => r.source === 'test_batch' || r.source === 'rules_test'
    || isTestMember(r.member_id, (memberMap.get(r.member_id) || {}).email, admins, testIds);

  let monthCount = 0;
  let monthPence = 0;
  let notReallyWaiting = 0;
  const usersLast30 = new Set();
  for (const r of rows || []) {
    const reviewed = r.critique_reviews && (Array.isArray(r.critique_reviews) ? r.critique_reviews.length : true);
    const test = isTest(r);
    if (r.status === 'complete') {
      if (String(r.created_at || '').slice(0, 7) === monthKey) {
        if (r.source !== 'rules_test' && !isPlaywrightTestMember(r.member_id)) monthCount += 1;
        monthPence += Number(r.cost_pence) || 0;
      }
      if (r.created_at >= since30 && r.member_id && !test) usersLast30.add(r.member_id);
    }
    if (r.member_feedback === 'not_really' && !reviewed && !test) notReallyWaiting += 1;
  }

  return res.status(200).json({
    month_key: monthKey,
    critiques_this_month: monthCount,
    cost_this_month_pounds: Math.round(monthPence) / 100,
    members_using_30d: usersLast30.size,
    not_really_waiting: notReallyWaiting
  });
};
