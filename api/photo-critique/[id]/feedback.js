const { getSupabase } = require('../../../lib/photo-critique/supabase');
const { buildFeedbackUpdate } = require('../../../lib/photo-critique/feedback-note');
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
 * Body: { member_feedback: 'yes' | 'partly' | 'not_really', note?: string }
 * The optional note (<=1000 chars, HTML stripped) is saved with a timestamp
 * only when non-empty; an answer-only save never clears an existing note.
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
  const built = buildFeedbackUpdate(body);
  if (!built.ok) return res.status(built.status || 400).json({ error: built.error });

  const { data: row } = await sb.from('critiques').select('id, member_id').eq('id', id).maybeSingle();
  if (!row) return res.status(404).json({ error: 'Not found' });
  if (!canAccessCritique(auth, row)) return res.status(403).json({ error: 'Forbidden' });

  const { error } = await sb.from('critiques').update(built.update).eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({
    ok: true,
    member_feedback: built.update.member_feedback,
    member_feedback_note: built.update.member_feedback_note ?? null,
    member_feedback_at: built.update.member_feedback_at ?? null
  });
};
