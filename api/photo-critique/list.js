const { getSupabase } = require('../../lib/photo-critique/supabase');
const { allowanceOf } = require('../../lib/photo-critique/allowance');
const { signedReadUrl, THUMBS } = require('../../lib/photo-critique/storage');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/list.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  const memberId = auth.memberId;
  const summaryOnly = String(req.query.summary || '') === '1';
  const allowance = await allowanceOf(sb, memberId, { unlimited: auth.isAdmin, email: auth.email || null });

  const { count: critiquedTotal, error: countErr } = await sb
    .from('critiques')
    .select('id', { count: 'exact', head: true })
    .eq('member_id', memberId)
    .eq('source', 'member')
    .eq('status', 'complete');
  if (countErr) return res.status(500).json({ error: countErr.message });
  const critiqued_total = critiquedTotal || 0;

  if (summaryOnly) {
    return res.status(200).json({ allowance, critiqued_total, items: [] });
  }

  const { data, error } = await sb
    .from('critiques')
    .select('id, created_at, status, genre, intention, route, source')
    .eq('member_id', memberId)
    .eq('source', 'member')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return res.status(500).json({ error: error.message });

  const items = [];
  for (const row of data || []) {
    const { data: thumb } = await sb
      .from('critique_images')
      .select('storage_path, bucket, deleted_at')
      .eq('critique_id', row.id)
      .eq('kind', 'thumb')
      .maybeSingle();
    let thumb_url = null;
    if (thumb && !thumb.deleted_at) {
      thumb_url = await signedReadUrl(sb, thumb.bucket || THUMBS, thumb.storage_path);
    }
    items.push({ ...row, thumb_url });
  }

  return res.status(200).json({ allowance, critiqued_total, items });
};
