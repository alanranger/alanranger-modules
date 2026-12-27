const { getSupabase } = require('../../lib/photo-critique/supabase');
const { purgeExpired } = require('../../lib/photo-critique/demo-invite');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/demo-purge.js');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
  const hdr = String(req.headers.authorization || '');
  const vercelCron = req.headers['x-vercel-cron'] === '1';
  if (secret && hdr !== `Bearer ${secret}` && !vercelCron) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });
  const purged = await purgeExpired(sb);
  return res.status(200).json({ ok: true, purged });
};
