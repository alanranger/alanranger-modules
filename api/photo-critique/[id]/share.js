const { getSupabase } = require('../../../lib/photo-critique/supabase');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed
} = require('../../../lib/photo-critique/member-auth');
const {
  activeShare,
  createOrReuseShare,
  revokeShare,
  sharePageUrl
} = require('../../../lib/photo-critique/critique-share');

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('photo-critique');
  return i >= 0 ? parts[i + 1] : null;
}

module.exports = async (req, res) => {
  try { res.setHeader('x-ar-route', 'api/photo-critique/[id]/share.js'); } catch (_e) { /* ignore */ }
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Forbidden' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const id = idFromReq(req);
  if (!id) return res.status(400).json({ error: 'id required' });

  const { data: critique, error: findErr } = await sb
    .from('critiques')
    .select('id, status')
    .eq('id', id)
    .maybeSingle();
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (critique.status !== 'complete') {
    return res.status(400).json({ error: 'Only complete critiques can be shared' });
  }

  try {
    if (req.method === 'GET') {
      const row = await activeShare(sb, id);
      if (!row) return res.status(200).json({ active: false, url: null, token: null });
      return res.status(200).json({
        active: true,
        token: row.token,
        url: sharePageUrl(row.token),
        created_at: row.created_at
      });
    }
    if (req.method === 'POST') {
      const out = await createOrReuseShare(sb, id, auth.memberId);
      return res.status(200).json({ ok: true, ...out });
    }
    if (req.method === 'DELETE') {
      await revokeShare(sb, id);
      return res.status(200).json({ ok: true, revoked: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};