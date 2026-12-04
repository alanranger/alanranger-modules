/**
 * Top-level Vercel function (NOT under /api/photo-critique/*).
 * The photo-critique/[id] catch-all + dual api/pages tree still mis-route
 * choose-intention → run.js live ("Pick an intention first"). This path avoids that.
 */
const { getSupabase } = require('../lib/photo-critique/supabase');
const { runCritiquePipeline } = require('../lib/photo-critique/run-critique');
const {
  requireVerifiedMember,
  canAccessCritique,
  setCors,
  corsAllowed,
  readBody
} = require('../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  res.setHeader('x-ar-handler', 'pc-choose-intention');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers['x-ar-probe'] === '1') {
    return res.status(200).json({ handler: 'pc-choose-intention', ok: true });
  }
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
  if (!critiqueId || !intention) {
    return res.status(400).json({
      error: 'critique_id and intention required',
      handler: 'pc-choose-intention'
    });
  }

  const { data: critique, error } = await sb.from('critiques').select('*').eq('id', critiqueId).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (!canAccessCritique(auth, critique)) return res.status(403).json({ error: 'Forbidden' });
  if (critique.status !== 'awaiting_intention') {
    return res.status(400).json({
      error: 'Critique is not waiting for an intention',
      handler: 'pc-choose-intention',
      status: critique.status
    });
  }

  let intention_source = body.intention_source || null;
  const allowed = ['own_written', 'suggested_1', 'suggested_2', 'suggested_3'];
  if (intention_source && !allowed.includes(intention_source)) intention_source = null;
  if (!intention_source) {
    const suggestions = critique.suggested_intentions
      || critique.critique?.suggested_intentions
      || [];
    const idx = suggestions.findIndex((s) => String(s).trim() === intention);
    intention_source = idx >= 0 ? `suggested_${idx + 1}` : 'own_written';
  }

  const { error: upErr } = await sb.from('critiques').update({
    intention,
    intention_source,
    route: 'B',
    status: 'critiquing'
  }).eq('id', critiqueId);
  if (upErr) return res.status(500).json({ error: upErr.message });

  try {
    const { data: fresh } = await sb.from('critiques').select('*').eq('id', critiqueId).single();
    const updated = { ...(fresh || critique), intention, intention_source, route: 'B', status: 'critiquing' };
    const result = await runCritiquePipeline(sb, updated, { keepWorking: critique.source === 'test_batch' });
    return res.status(200).json({
      id: critiqueId,
      status: result.status,
      tokens_in: result.tokens_in,
      tokens_out: result.tokens_out,
      cost_pence: result.cost_pence,
      handler: 'pc-choose-intention'
    });
  } catch (e) {
    return res.status(500).json({
      error: e.message || String(e),
      stop_reason: e.stop_reason || null,
      retryable: true,
      handler: 'pc-choose-intention'
    });
  }
};
