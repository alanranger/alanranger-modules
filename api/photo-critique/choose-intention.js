const { getSupabase } = require('../../lib/photo-critique/supabase');
const { runCritiquePipeline } = require('../../lib/photo-critique/run-critique');
const { deleteWorkingAndCrops } = require('../../lib/photo-critique/storage');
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
  const intention = String(body.intention || '').trim();
  if (!critiqueId || !intention) return res.status(400).json({ error: 'critique_id and intention required' });

  const { data: critique, error } = await sb.from('critiques').select('*').eq('id', critiqueId).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (!canAccessCritique(auth, critique)) return res.status(403).json({ error: 'Forbidden' });
  if (critique.status !== 'awaiting_intention') {
    return res.status(400).json({ error: 'Critique is not waiting for an intention' });
  }

  const { error: upErr } = await sb.from('critiques').update({
    intention,
    route: 'B',
    status: 'critiquing'
  }).eq('id', critiqueId);
  if (upErr) return res.status(500).json({ error: upErr.message });

  try {
    const updated = { ...critique, intention, route: 'B' };
    const result = await runCritiquePipeline(sb, updated, { keepWorking: critique.source === 'test_batch' });
    if (result.status !== 'complete') {
      await sb.from('critiques').update({ status: 'complete', intention, route: 'B' }).eq('id', critiqueId);
      if (critique.source === 'member') await deleteWorkingAndCrops(sb, critiqueId);
    }
    return res.status(200).json({ id: critiqueId, status: 'complete' });
  } catch (e) {
    await sb.from('critiques').update({ status: 'failed' }).eq('id', critiqueId);
    return res.status(500).json({ error: e.message || String(e) });
  }
};
