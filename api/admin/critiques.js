const { getSupabase } = require('../../lib/photo-critique/supabase');
const { createUploadPlan } = require('../../lib/photo-critique/storage');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const { buildCritiqueListItems } = require('../../lib/photo-critique/critique-admin');
const { randomUUID } = require('crypto');

module.exports = async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 403).json({ error: auth.error || 'Admin required' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  if (req.method === 'GET') {
    // Return every complete (or already-reviewed) critique; the UI handles
    // tabs, search, member type, route and feedback filters + tiles client-side.
    const { data: rows, error } = await sb
      .from('critiques')
      .select('id, created_at, status, source, route, genre, intention, intention_source, member_id, member_feedback, member_feedback_note, member_feedback_at, cost_pence, critique, critique_reviews(verdict, is_worked_example)')
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) return res.status(500).json({ error: error.message });

    const reviewable = (rows || []).filter(
      (r) => r.status === 'complete' || (r.critique_reviews && (Array.isArray(r.critique_reviews) ? r.critique_reviews.length : true))
    );
    const items = await buildCritiqueListItems(sb, reviewable);
    return res.status(200).json({ items });
  }

  if (req.method === 'POST') {
    const body = readBody(req);
    if (body.action === 'test_batch') {
      const batch_id = randomUUID();
      const count = Math.max(1, Math.min(20, Number(body.count) || 1));
      const created = [];
      for (let i = 0; i < count; i += 1) {
        const { data: critique, error } = await sb.from('critiques').insert({
          member_id: auth.memberId,
          source: 'test_batch',
          batch_id,
          route: body.intention ? 'A' : 'B',
          intention: body.intention || null,
          genre: body.genre || null,
          edited: !!body.edited,
          status: 'uploading'
        }).select('*').single();
        if (error) return res.status(500).json({ error: error.message });
        const uploads = await createUploadPlan(sb, critique.id);
        created.push({ critique_id: critique.id, uploads });
      }
      return res.status(200).json({ batch_id, items: created });
    }
    return res.status(400).json({ error: 'Unknown action' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
