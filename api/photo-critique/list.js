const { getSupabase } = require('../../lib/photo-critique/supabase');
const { allowanceOf } = require('../../lib/photo-critique/allowance');
const { signedReadUrl, THUMBS } = require('../../lib/photo-critique/storage');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');

const PAGE_SIZE = 5;

async function lastCompleteItem(sb, memberId) {
  const { data, error } = await sb
    .from('critiques')
    .select('id, created_at, status, genre, intention, parent_critique_id, critique')
    .eq('member_id', memberId)
    .eq('source', 'member')
    .is('member_hidden_at', null)
    .eq('status', 'complete')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data || !data[0]) return null;
  const row = data[0];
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
  const c = row.critique && typeof row.critique === 'object' ? row.critique : {};
  const cmp = c.comparison && typeof c.comparison === 'object' ? c.comparison : {};
  return {
    id: row.id,
    title: c.title || row.intention || 'Your last critique',
    genre: row.genre || null,
    thumb_url,
    parent_critique_id: row.parent_critique_id || null,
    parent_issue_status: cmp.parent_issue_status || null,
    created_at: row.created_at
  };
}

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
  const allowance = await allowanceOf(sb, memberId, {
    unlimited: auth.isAdmin,
    email: auth.email || null,
    member: auth.member || null
  });

  // All-time completed count — includes member-hidden rows (delete must not change counts).
  const { count: critiquedTotal, error: countErr } = await sb
    .from('critiques')
    .select('id', { count: 'exact', head: true })
    .eq('member_id', memberId)
    .eq('source', 'member')
    .eq('status', 'complete');
  if (countErr) return res.status(500).json({ error: countErr.message });
  const critiqued_total = critiquedTotal || 0;

  if (summaryOnly) {
    const last = await lastCompleteItem(sb, memberId);
    return res.status(200).json({ allowance, critiqued_total, items: [], last });
  }

  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const { data, error, count: visibleCount } = await sb
    .from('critiques')
    .select('id, created_at, status, genre, intention, route, source', { count: 'exact' })
    .eq('member_id', memberId)
    .eq('source', 'member')
    .is('member_hidden_at', null)
    .order('created_at', { ascending: false })
    .range(from, to);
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

  const total_visible = visibleCount || 0;
  const total_pages = Math.max(1, Math.ceil(total_visible / PAGE_SIZE));

  return res.status(200).json({
    allowance,
    critiqued_total,
    items,
    page,
    page_size: PAGE_SIZE,
    total_visible,
    total_pages
  });
};
