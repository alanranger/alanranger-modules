/**
 * TEMPORARY admin-only Opus structured-output smoke (intentions schema + tiny image).
 * Remove after QUESTION-2026-12-03-2205 is verified live.
 */
const fs = require('fs');
const path = require('path');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');
const { callIntentionsOnly } = require('../../lib/photo-critique/claude-call');

module.exports = async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Admin only' });

  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY missing' });
  }

  try {
    const fixture = path.join(process.cwd(), 'tests/fixtures/sample.jpg');
    const workingJpeg = fs.readFileSync(fixture);
    const out = await callIntentionsOnly({
      criteriaText: 'You are a photography tutor. Return only the required JSON fields.',
      model: process.env.CRITIQUE_MODEL || 'claude-opus-5-5',
      genre: 'Landscape',
      edited: false,
      measurements: { width: 100, height: 100, note: 'smoke' },
      workingJpeg
    });
    const ok =
      Array.isArray(out.data?.suggested_intentions) &&
      out.data.suggested_intentions.length === 3 &&
      out.data?.technical_gate;
    return res.status(200).json({
      ok: !!ok,
      request_id: out.request_id,
      stop_reason: out.stop_reason,
      tokens_in: out.tokens_in,
      tokens_out: out.tokens_out,
      cost_pence: out.cost_pence,
      suggested_intentions: out.data?.suggested_intentions || null,
      technical_gate: out.data?.technical_gate || null
    });
  } catch (e) {
    return res.status(500).json({
      ok: false,
      error: e.message || String(e),
      stop_reason: e.stop_reason || null,
      request_id: e.request_id || null
    });
  }
};
