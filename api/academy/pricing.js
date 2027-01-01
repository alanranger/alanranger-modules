const { createClient } = require('@supabase/supabase-js');
const { publicPricingPayload } = require('../../lib/academy-pricing');
const { readMonthlyOfferEnabled } = require('../../lib/academy-monthly-offer');

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('Cache-Control', 'no-store');
}

function getSupabase() {
  return createClient(
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const enabled = await readMonthlyOfferEnabled(getSupabase());
    return res.status(200).json(publicPricingPayload(enabled));
  } catch (err) {
    return res.status(200).json(publicPricingPayload(false));
  }
};
