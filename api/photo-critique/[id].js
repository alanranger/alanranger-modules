const { getSupabase } = require('../../lib/photo-critique/supabase');
const { signedReadUrl } = require('../../lib/photo-critique/storage');
const {
  requireVerifiedMember,
  canAccessCritique,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');

/**
 * Static sibling routes that must not be captured by this [id] handler.
 * Use static require() so Vercel/webpack bundles each handler (dynamic require maps break).
 */
const RESERVED = {
  session: require('./session'),
  list: require('./list'),
  run: require('./run'),
  'upload-urls': require('./upload-urls'),
  'choose-intention': require('./choose-intention'),
  'pick-intention': require('./pick-intention'),
  'create-session': require('./create-session'),
  'cleanup-failed': require('./cleanup-failed'),
  'admin-credits': require('./admin-credits')
};

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('photo-critique');
  return i >= 0 ? parts[i + 1] : null;
}

module.exports = async (req, res) => {
  const id = idFromReq(req);
  if (id && RESERVED[id]) {
    // Safety net only — static sibling files should win in routing.
    return RESERVED[id](req, res);
  }

  try { res.setHeader('x-ar-route', 'api/photo-critique/[id].js'); } catch (_e) { /* ignore */ }
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  if (!id) return res.status(400).json({ error: 'id required' });

  if (req.method === 'POST' && String(req.url || '').includes('/feedback')) {
    const body = readBody(req);
    const feedback = body.member_feedback;
    if (!['yes', 'partly', 'not_really'].includes(feedback)) {
      return res.status(400).json({ error: 'member_feedback must be yes, partly, or not_really' });
    }
    const { data: row } = await sb.from('critiques').select('id, member_id').eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!canAccessCritique(auth, row)) return res.status(403).json({ error: 'Forbidden' });
    const { error } = await sb.from('critiques').update({ member_feedback: feedback }).eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { data: critique, error } = await sb.from('critiques').select('*').eq('id', id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (!canAccessCritique(auth, critique)) return res.status(403).json({ error: 'Forbidden' });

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
