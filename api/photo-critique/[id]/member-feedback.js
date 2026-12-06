const { getSupabase } = require('../../../lib/photo-critique/supabase');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed,
  readBody
} = require('../../../lib/photo-critique/member-auth');
const {
  buildMemberFeedbackPayload,
  canWriteFeedback
} = require('../../../lib/photo-critique/member-feedback');

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('photo-critique');
  return i >= 0 ? parts[i + 1] : null;
}

async function loadOwn(sb, id) {
  const { data, error } = await sb
    .from('critiques')
    .select('id, member_id, status, critique')
    .eq('id', id)
    .maybeSingle();
  if (error) return { error };
  return { row: data };
}

module.exports = async (req, res) => {
  try { res.setHeader('x-ar-route', 'api/photo-critique/[id]/member-feedback.js'); } catch (_e) { /* ignore */ }
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'GET' && req.method !== 'PUT') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  const id = idFromReq(req);
  if (!id) return res.status(400).json({ error: 'id required' });

  const found = await loadOwn(sb, id);
  if (found.error) return res.status(500).json({ error: found.error.message });
  if (!found.row) return res.status(404).json({ error: 'Not found' });
  if (!canWriteFeedback(auth, found.row) && !auth.isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  if (req.method === 'GET') {
    const { data } = await sb
      .from('critique_member_feedback')
      .select('*')
      .eq('critique_id', id)
      .maybeSingle();
    return res.status(200).json({ feedback: data || null });
  }

  if (!canWriteFeedback(auth, found.row)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (found.row.status !== 'complete') {
    return res.status(400).json({ error: 'Critique is not complete' });
  }

  const { data: existing } = await sb
    .from('critique_member_feedback')
    .select('id, locked_at')
    .eq('critique_id', id)
    .eq('member_id', auth.memberId)
    .maybeSingle();
  if (existing?.locked_at) {
    return res.status(409).json({ error: 'Feedback is locked' });
  }

  const built = buildMemberFeedbackPayload(readBody(req), found.row.critique);
  if (!built.ok) return res.status(400).json({ error: built.error });

  const now = new Date().toISOString();
  const row = {
    critique_id: id,
    member_id: auth.memberId,
    ...built.payload,
    updated_at: now,
    submitted_at: existing ? undefined : now
  };
  if (!existing) row.submitted_at = now;

  const q = existing
    ? sb.from('critique_member_feedback').update({
      point_marks: row.point_marks,
      circles: row.circles,
      usefulness: row.usefulness,
      note: row.note,
      updated_at: now
    }).eq('id', existing.id).select('*').single()
    : sb.from('critique_member_feedback').insert(row).select('*').single();

  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true, feedback: data });
};
