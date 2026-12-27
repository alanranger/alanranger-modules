const { getSupabase } = require('../../lib/photo-critique/supabase');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed
} = require('../../lib/photo-critique/member-auth');
const { isDemoMemberId, inviteByMember, decorateInvite } = require('../../lib/photo-critique/demo-invite');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/demo-me.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  if (!isDemoMemberId(auth.memberId)) return res.status(200).json({ demo: false });
  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });
  try {
    const invite = await inviteByMember(sb, auth.memberId);
    if (!invite) return res.status(200).json({ demo: false });
    const usage = await decorateInvite(sb, invite);
    return res.status(200).json({
      demo: true,
      converted: !!usage.converted,
      name: usage.name,
      photos_left: usage.photos_left,
      photos_allowed: usage.photos_allowed,
      photos_used: usage.photos_used,
      reedits_used: usage.reedits_used,
      re_edits_per_photo: usage.re_edits_per_photo,
      days_left: usage.converted ? null : usage.days_left,
      expires_label: usage.expires_label,
      status: usage.status,
      access_expires_at: usage.access_expires_at
    });
  } catch (_e) {
    return res.status(200).json({ demo: true, photos_left: 0, photos_allowed: 0, days_left: null, expires_label: '', status: 'Active' });
  }
};
