const { getSupabase } = require('../../lib/photo-critique/supabase');
const { runReminders } = require('../../lib/photo-critique/booking-thankyou');

function cronOk(req) {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
  const hdr = String(req.headers.authorization || '');
  const vercelCron = req.headers['x-vercel-cron'] === '1';
  return vercelCron || (secret && hdr === `Bearer ${secret}`);
}

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/booking-thankyou-remind.js');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!cronOk(req)) return res.status(401).json({ error: 'Unauthorized' });
  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });
  try {
    const forceId = String(req.query?.invite_id || req.body?.invite_id || '');
    const out = await runReminders(sb, { forceId: forceId || null, ignoreHour: Boolean(forceId) });
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 200) });
  }
};
