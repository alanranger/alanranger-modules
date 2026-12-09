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
const { memberFacingRunError } = require('../../lib/photo-critique/member-errors');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/run.js');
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

  if (critique.status === 'complete') {
    return res.status(400).json({ error: 'Critique already complete' });
  }
  if (critique.status === 'awaiting_intention') {
    return res.status(400).json({ error: 'Pick an intention first' });
  }

  const intention = body.intention !== undefined
    ? (String(body.intention || '').trim() || null)
    : critique.intention;
  const genreRaw = body.genre !== undefined ? String(body.genre || '').trim() : (critique.genre || '');
  const genre = (!genreRaw || /^not sure/i.test(genreRaw)) ? null : genreRaw;
  const edited = body.edited !== undefined ? body.edited === true : !!critique.edited;
  const route = intention ? 'A' : 'B';
  const intention_source = intention
    ? (critique.intention_source || body.intention_source || 'own_upload')
    : null;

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
    status: 'measuring',
    intention,
    intention_source,
    genre,
    edited,
    route
  });
  if (!claim.ok) {
    return res.status(409).json(conflictBody(claim));
  }

  try {
    await sb.from('critiques').update({ status: 'critiquing' }).eq('id', critiqueId);
    const keepWorking = critique.source === 'test_batch' || !intention;
    const fresh = { ...critique, ...claim.row, status: 'critiquing', intention, intention_source, genre, edited, route };
    const result = await runCritiquePipeline(sb, fresh, {
      keepWorking,
      member: auth.member || null
    });
    return res.status(200).json({
      id: result.id,
      status: result.status,
      route: result.route,
      suggested_intentions: result.suggested_intentions,
      tokens_in: result.tokens_in,
      tokens_out: result.tokens_out,
      cost_pence: result.cost_pence,
      critique: result.status === 'complete'
        ? result.critique
        : (result.route === 'B'
          ? {
              suggested_intentions: result.suggested_intentions,
              technique_preview: result.critique?.technique_lines,
              technical_gate: result.critique?.technical_gate
            }
          : result.critique)
    });
  } catch (e) {
    return res.status(500).json({
      error: memberFacingRunError(e.message || String(e)),
      stop_reason: e.stop_reason || null,
      retryable: true
    });
  }
};
