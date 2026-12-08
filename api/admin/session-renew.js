/**
 * Quietly mint a fresh 30-day admin HMAC when the current one is still valid.
 */
const {
  requireVerifiedAdmin,
  mintSession,
  ADMIN_SESSION_TTL_SEC,
  currentAdminSessionVer
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  const av = await currentAdminSessionVer();
  const token = mintSession({
    memberId: auth.memberId,
    email: auth.email,
    isAdmin: true,
    av
  }, ADMIN_SESSION_TTL_SEC);
  return res.status(200).json({ token, expires_in: ADMIN_SESSION_TTL_SEC });
};
