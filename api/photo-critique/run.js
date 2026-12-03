const { getSupabase } = require('../../lib/photo-critique/supabase');
const { runCritiquePipeline } = require('../../lib/photo-critique/run-critique');
const {
  requireVerifiedMember,
  canAccessCritique,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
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

  const body = readBody(req);
  const critiqueId = body.critique_id;
  if (!critiqueId) return res.status(400).json({ error: 'critique_id required' });

  const { data: critique, error } = await sb.from('critiques').select('*').eq('id', critiqueId).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (!canAccessCritique(auth, critique)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  await sb.from('critiques').update({ status: 'measuring' }).eq('id', critiqueId);

  try {
    await sb.from('critiques').update({ status: 'critiquing' }).eq('id', critiqueId);
    const keepWorking = critique.source === 'test_batch' || !critique.intention;
    const result = await runCritiquePipeline(sb, critique, { keepWorking });
    return res.status(200).json({
      id: result.id,
      status: result.status,
      route: result.route,
      suggested_intentions: result.suggested_intentions,
      critique: result.status === 'complete'
        ? result.critique
        : (result.route === 'B'
          ? { suggested_intentions: result.suggested_intentions, technique_preview: result.critique?.technique_lines }
          : result.critique)
    });
  } catch (e) {
    await sb.from('critiques').update({ status: 'failed' }).eq('id', critiqueId);
    return res.status(500).json({ error: e.message || String(e) });
  }
};
