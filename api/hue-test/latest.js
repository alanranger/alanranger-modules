const { createClient } = require('@supabase/supabase-js');
const { requireVerifiedMember } = require('../../lib/photo-critique/member-auth');

function getSupabase() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Critique-Session');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) {
    return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  }

  const supabase = getSupabase();
  if (!supabase) {
    return res.status(500).json({ error: 'Supabase not configured' });
  }

  // Identity from verified token only — ignore query member_id spoofing.
  const memberId = auth.memberId;

  const { data, error } = await supabase
    .from('academy_hue_test_results')
    .select('id, created_at, total_score, row_scores, band_errors, source')
    .eq('member_id', memberId)
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) {
    console.error('[hue-test] Latest fetch error', error);
    return res.status(500).json({ error: 'Failed to fetch result' });
  }

  res.setHeader('Cache-Control', 'no-store');
  const latest = data?.length ? data[0] : null;
  return res.status(200).json({ data: latest });
};
