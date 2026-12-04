/**
 * Poll Anthropic Message Batches for admin test critiques and apply any that have completed.
 * Auth: CRON_SECRET (Vercel cron) or a verified admin. Safe to call often — applying a result is
 * idempotent (critiques already out of 'queued' are skipped).
 */
const { getSupabase } = require('../../lib/photo-critique/supabase');
const { pollAllQueued, pollBatchProvider } = require('../../lib/photo-critique/batch');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/batch-poll.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { authorizeSideEffect } = require('../../lib/adminSideEffectAuth');
  let allowed = authorizeSideEffect(req).ok;
  if (!allowed) {
    const auth = await requireVerifiedAdmin(req);
    allowed = auth.ok;
  }
  if (!allowed) return res.status(401).json({ error: 'Not authorised' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const body = req.method === 'POST' ? readBody(req) : {};
  const providerId = body.provider_id || req.query?.provider_id || null;
  try {
    const result = providerId ? await pollBatchProvider(sb, providerId) : await pollAllQueued(sb);
    return res.status(200).json(result);
  } catch (e) {
    return res.status(500).json({ error: e.message || String(e) });
  }
};
