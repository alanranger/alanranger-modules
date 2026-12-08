/**
 * Exchange a verified Memberstack token for a short-lived critique session.
 * Called from alanranger.com (where Memberstack login lives) before opening
 * the tool on alanranger-modules.vercel.app.
 */
const {
  requireVerifiedMember,
  mintSession,
  setCors,
  corsAllowed,
  SESSION_TTL_SEC,
  ADMIN_SESSION_TTL_SEC,
  currentAdminSessionVer
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/session.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!corsAllowed(req, res) && req.headers.origin) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Only accept a raw Memberstack token here (not an existing critique session loop).
  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  if (auth.via === 'session') {
    // Already a session — refresh it from the verified claims we already trust.
  }

  try {
    const ttl = auth.isAdmin ? ADMIN_SESSION_TTL_SEC : SESSION_TTL_SEC;
    const av = auth.isAdmin ? await currentAdminSessionVer() : undefined;
    const token = mintSession({
      memberId: auth.memberId,
      email: auth.email,
      isAdmin: auth.isAdmin,
      av
    }, ttl);
    return res.status(200).json({
      token,
      expires_in: ttl,
      member_id: auth.memberId,
      is_admin: auth.isAdmin
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
