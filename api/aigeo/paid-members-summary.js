// Machine-readable Paid Academy counts for AI GEO Audit (Bearer ACADEMY_CRON_SECRET or CRON_SECRET).

const { createClient } = require('@supabase/supabase-js');
const { authorizeSideEffect } = require('../../lib/adminSideEffectAuth');
const { summarizePaidMembers } = require('../../lib/paid-members-summary');

function authorizeGeoRead(req) {
  const geoSecret = String(process.env.ACADEMY_CRON_SECRET || '').trim();
  if (geoSecret) {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cronHeader = String(req.headers['x-cron-secret'] || '').trim();
    if (bearer === geoSecret || cronHeader === geoSecret) {
      return { ok: true, via: 'academy-cron-secret' };
    }
  }
  return authorizeSideEffect(req);
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, x-cron-secret');
    return res.status(204).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = authorizeGeoRead(req);
  if (!auth.ok) {
    return res.status(auth.status || 401).json({ error: auth.error || 'Unauthorized' });
  }

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data, error } = await supabase
    .from('ms_members_cache')
    .select('member_id, email, plan_summary');

  if (error) {
    return res.status(500).json({ error: 'supabase_read_failed', message: error.message });
  }

  const summary = summarizePaidMembers(data || []);
  return res.status(200).json({
    ...summary,
    source: 'ms_members_cache',
    auth_via: auth.via
  });
};