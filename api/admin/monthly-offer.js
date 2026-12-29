const { createClient } = require('@supabase/supabase-js');
const { assertAdminRequest } = require('../../lib/assertAdminRequest');
const { publicPricingPayload } = require('../../lib/academy-pricing');
const {
  readMonthlyOfferEnabled,
  writeMonthlyOfferEnabled
} = require('../../lib/academy-monthly-offer');

function getSupabase() {
  return createClient(
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

module.exports = async (req, res) => {
  const auth = await assertAdminRequest(req, res);
  if (!auth) return;
  const sb = getSupabase();
  try {
    if (req.method === 'GET') {
      const enabled = await readMonthlyOfferEnabled(sb);
      return res.status(200).json({
        monthly_offer_enabled: enabled,
        pricing: publicPricingPayload(enabled)
      });
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      if (typeof body.enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled boolean required' });
      }
      const enabled = await writeMonthlyOfferEnabled(sb, body.enabled);
      return res.status(200).json({ monthly_offer_enabled: enabled });
    }
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'monthly_offer_failed' });
  }
};
