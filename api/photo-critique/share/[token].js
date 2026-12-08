const { getSupabase } = require('../../../lib/photo-critique/supabase');
const { loadShareRow, publicCritiquePayload } = require('../../../lib/photo-critique/critique-share');
const { allow: rateAllow } = require('../../../lib/photo-critique/simple-rate-limit');

function tokenFromReq(req) {
  if (req.query?.token) return req.query.token;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('share');
  return i >= 0 ? parts[i + 1] : null;
}

function clientKey(req) {
  const xf = req.headers['x-forwarded-for'];
  const ip = (typeof xf === 'string' ? xf.split(',')[0] : '') || req.socket?.remoteAddress || 'unknown';
  return String(ip).trim() || 'unknown';
}

module.exports = async (req, res) => {
  try { res.setHeader('x-ar-route', 'api/photo-critique/share/[token].js'); } catch (_e) { /* ignore */ }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const key = `share:${clientKey(req)}`;
  if (!rateAllow(key, { limit: 90, windowMs: 60_000 })) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many requests' });
  }

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const token = tokenFromReq(req);
  if (!token) return res.status(400).json({ error: 'token required' });

  let row;
  try {
    row = await loadShareRow(sb, token);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
  if (!row || row.revoked_at) {
    return res.status(404).json({ error: 'unavailable', code: 'revoked_or_unknown' });
  }

  try {
    const payload = await publicCritiquePayload(sb, row.critique_id);
    if (!payload) return res.status(404).json({ error: 'unavailable', code: 'not_ready' });
    return res.status(200).json(payload);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};