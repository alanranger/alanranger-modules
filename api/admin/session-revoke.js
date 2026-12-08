/**
 * Bump academy_config.admin_session_ver so every existing admin HMAC fails verify.
 */
const {
  requireVerifiedAdmin,
  bumpAdminSessionVer
} = require('../../lib/photo-critique/member-auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  try {
    const ver = await bumpAdminSessionVer();
    return res.status(200).json({ ok: true, ver });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Revoke failed' });
  }
};
