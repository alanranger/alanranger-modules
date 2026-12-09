const { getSupabase } = require('../../lib/photo-critique/supabase');
const { listPackPlans } = require('../../lib/photo-critique/packs');
const { resolveMemberPlan, packRulesFor, syncPlanCacheForRead } = require('../../lib/photo-critique/credits');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');

module.exports = async function handler(req, res) {
  res.setHeader('x-ar-route', 'api/photo-critique/packs.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  try {
    const packs = await listPackPlans(sb);
    await syncPlanCacheForRead(sb, auth.memberId, auth.member || null);
    const plan = await resolveMemberPlan(sb, auth.memberId, auth.email || null);
    const packRules = await packRulesFor(sb, plan.kind);
    return res.status(200).json({
      packs,
      can_buy: packRules.can_buy_packs,
      plan: plan.kind
    });
  } catch (err) {
    console.error('[photo-critique/packs]', err);
    return res.status(500).json({ error: err.message });
  }
};
