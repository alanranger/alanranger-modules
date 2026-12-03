const { getSupabase } = require('../../lib/photo-critique/supabase');
const { signedReadUrl } = require('../../lib/photo-critique/storage');
const { resolveMember, cors, readBody } = require('../../lib/photo-critique/member-auth');

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('photo-critique');
  return i >= 0 ? parts[i + 1] : null;
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await resolveMember(req);
  const id = idFromReq(req);
  if (!id) return res.status(400).json({ error: 'id required' });

  if (req.method === 'POST' && String(req.url || '').includes('/feedback')) {
    const body = readBody(req);
    const feedback = body.member_feedback;
    if (!['yes', 'partly', 'not_really'].includes(feedback)) {
      return res.status(400).json({ error: 'member_feedback must be yes, partly, or not_really' });
    }
    const { data: row } = await sb.from('critiques').select('id, member_id').eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (row.member_id && auth.memberId && row.member_id !== auth.memberId && !auth.isAdmin) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { error } = await sb.from('critiques').update({ member_feedback: feedback }).eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { data: critique, error } = await sb.from('critiques').select('*').eq('id', id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (critique.member_id && auth.memberId && critique.member_id !== auth.memberId && !auth.isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const { data: images } = await sb
    .from('critique_images')
    .select('kind, bucket, storage_path, deleted_at')
    .eq('critique_id', id);
  const urls = {};
  for (const img of images || []) {
    if (img.deleted_at) continue;
    urls[img.kind] = await signedReadUrl(sb, img.bucket, img.storage_path);
  }

  return res.status(200).json({ critique, images: urls });
};
