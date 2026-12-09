const { getSupabase } = require('../../lib/photo-critique/supabase');
const { runCritiquePipeline } = require('../../lib/photo-critique/run-critique');
const { assertHasCredit } = require('../../lib/photo-critique/credits');
const { claimCritiqueRun, conflictBody } = require('../../lib/photo-critique/claim-run');
const {
  requireVerifiedMember,
  canAccessCritique,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/choose-intention.js');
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
  if (critique.status === 'complete') {
    return res.status(400).json({
      error: 'Critique already complete',
      handler: 'choose-intention',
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

  if ((critique.source || 'member') === 'member') {
    try {
      await assertHasCredit(sb, critique.member_id, {
        unlimited: auth.isAdmin,
        email: auth.email,
        member: auth.member || null
      });
    } catch (e) {
      if (e.code === 'NO_CREDITS') {
        return res.status(429).json({ error: e.message, allowance: e.allowance });
      }
      throw e;
    }
  }

  const claim = await claimCritiqueRun(sb, critiqueId, {
    status: 'critiquing',
    intention,
    intention_source,
    route: 'B'
  }, { fromStatuses: ['awaiting_intention'] });
  if (!claim.ok) {
    if (claim.already_running) return res.status(409).json(conflictBody(claim));
    return res.status(400).json({
      error: 'Critique is not waiting for an intention',
      handler: 'choose-intention',
      status: claim.status || critique.status
    });
  }

  try {
    const updated = { ...critique, ...claim.row, intention, intention_source, route: 'B', status: 'critiquing' };
    const result = await runCritiquePipeline(sb, updated, {
      keepWorking: critique.source === 'test_batch',
      member: auth.member || null
    });
    return res.status(200).json({
      id: critiqueId,
      status: result.status,
      tokens_in: result.tokens_in,
      tokens_out: result.tokens_out,
      cost_pence: result.cost_pence
    });
  } catch (e) {
    return res.status(500).json({
      error: e.message || String(e),
      stop_reason: e.stop_reason || null,
      retryable: true
    });
  }
};
