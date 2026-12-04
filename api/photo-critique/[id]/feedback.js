const { getSupabase } = require('../../../lib/photo-critique/supabase');
const {
  requireVerifiedMember,
  canAccessCritique,
  setCors,
  corsAllowed,
  readBody
} = require('../../../lib/photo-critique/member-auth');

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('photo-critique');
  return i >= 0 ? parts[i + 1] : null;
}

/**
 * POST /api/photo-critique/:id/feedback
 * Body: { member_feedback: 'yes' | 'partly' | 'not_really' }
 */
module.exports = async (req, res) => {
  try { res.setHeader('x-ar-route', 'api/photo-critique/[id]/feedback.js'); } catch (_e) { /* ignore */ }
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  const id = idFromReq(req);
  if (!id) return res.status(400).json({ error: 'id required' });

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
  return res.status(200).json({ ok: true, member_feedback: feedback });
};
