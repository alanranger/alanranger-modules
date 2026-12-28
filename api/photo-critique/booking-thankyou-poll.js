const { getSupabase } = require('../../lib/photo-critique/supabase');
const { pollBookings, sqsKey } = require('../../lib/photo-critique/booking-thankyou');

function cronOk(req) {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
  const hdr = String(req.headers.authorization || '');
  const vercelCron = req.headers['x-vercel-cron'] === '1';
  return vercelCron || (secret && hdr === `Bearer ${secret}`);
}

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/booking-thankyou-poll.js');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!cronOk(req)) return res.status(401).json({ error: 'Unauthorized' });
  const probe = String(req.query?.probe || '') === '1';
  try {
    if (probe) {
      if (!sqsKey()) return res.status(500).json({ ok: false, error: 'missing_env:SQUARESPACE_API_KEY', key_present: false });
      const out = await pollBookings(null, { probe: true });
      return res.status(200).json(out);
    }
    const sb = getSupabase();
    if (!sb) return res.status(500).json({ error: 'Supabase not configured' });
    if (!sqsKey()) return res.status(500).json({ ok: false, error: 'missing_env:SQUARESPACE_API_KEY', key_present: false });
    const out = await pollBookings(sb, { probe: false });
    return res.status(200).json(out);
  } catch (e) {
    const status = e.status === 401 ? 502 : 500;
    return res.status(status).json({
      ok: false,
      error: String(e.message || e).slice(0, 200),
      key_present: Boolean(sqsKey())
    });
  }
};
