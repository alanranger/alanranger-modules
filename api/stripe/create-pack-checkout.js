const { createPackCheckoutSession } = require('../../lib/photo-critique/packs');
const { getSupabase } = require('../../lib/photo-critique/supabase');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');

function parseJsonBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

module.exports = async function handler(req, res) {
  res.setHeader('x-ar-route', 'api/stripe/create-pack-checkout.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const body = parseJsonBody(req);
  try {
    const checkout = await createPackCheckoutSession(sb, {
      memberId: auth.memberId,
      email: auth.email || null,
      packKey: body.pack_key,
      member: auth.member || null,
      via: auth.via || null,
      signupSource: body.signup_source || body.src,
      utmSource: body.utm_source,
      utmMedium: body.utm_medium,
      utmCampaign: body.utm_campaign
    });
    return res.status(200).json({ url: checkout.url, id: checkout.id });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[create-pack-checkout]', err);
    return res.status(status).json({ error: err.message, code: err.code || null });
  }
};
