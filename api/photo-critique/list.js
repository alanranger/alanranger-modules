const { getSupabase } = require('../../lib/photo-critique/supabase');
const { allowanceOf } = require('../../lib/photo-critique/allowance');
const { signedReadUrl, THUMBS } = require('../../lib/photo-critique/storage');
const { resolveMember, cors } = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await resolveMember(req);
  const memberId = auth.memberId || req.query?.member_id;
  if (!memberId) return res.status(401).json({ error: 'Not authenticated' });

  const allowance = await allowanceOf(sb, memberId, { unlimited: auth.isAdmin });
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

  return res.status(200).json({ allowance, items });
};
