/**
 * Delete working/crops for failed critiques older than 24h (and optional id list).
 * Auth: CRON_SECRET or verified admin.
 */
const { getSupabase } = require('../../lib/photo-critique/supabase');
const { deleteWorkingAndCrops } = require('../../lib/photo-critique/storage');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/cleanup-failed.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cronSecret = process.env.CRON_SECRET || process.env.CLEANUP_SECRET;
  const headerSecret = req.headers['x-cron-secret'] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  let allowed = cronSecret && headerSecret && headerSecret === cronSecret;
  if (!allowed && req.headers.authorization) {
    const auth = await requireVerifiedAdmin(req);
    allowed = auth.ok;
  }
  if (!allowed) return res.status(401).json({ error: 'Not authorised' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const body = req.method === 'POST' ? readBody(req) : {};
  const forceIds = body.ids || (req.query?.id ? [req.query.id] : []);
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  let q = sb.from('critiques').select('id, status, created_at').eq('status', 'failed');
  if (forceIds.length) q = q.in('id', forceIds);
  else q = q.lt('created_at', cutoff);

  const { data: rows, error } = await q.limit(100);
  if (error) return res.status(500).json({ error: error.message });

  const cleaned = [];
  for (const row of rows || []) {
    await deleteWorkingAndCrops(sb, row.id);
    cleaned.push(row.id);
  }

  return res.status(200).json({ cleaned, count: cleaned.length });
};
