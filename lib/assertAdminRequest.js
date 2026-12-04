/**
 * Fail-closed admin gate for /api/admin/* and related business APIs.
 * Uses verified Memberstack token or signed critique session + ADMIN_EMAILS / Admin plan.
 */
async function assertAdminRequest(req, res) {
  const { requireVerifiedAdmin } = require('./photo-critique/member-auth');
  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) {
    res.status(auth.status || 401).json({ error: auth.error || 'Unauthorized' });
    return null;
  }
  return auth;
}

module.exports = { assertAdminRequest };
