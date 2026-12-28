/** GET ?t= — verify email HMAC, mint session, land on the signed dest. */

const { getSupabase } = require('../../lib/photo-critique/supabase');
const { mintSession } = require('../../lib/photo-critique/member-auth');
const {
  inviteByToken,
  completeInviteSignIn,
  uploadGate,
  isConvertedInvite,
  CONVERTED_SESSION_TTL_SEC
} = require('../../lib/photo-critique/demo-invite');
const {
  parseEmailLink,
  destWithSession,
  fallbackSignInUrl,
  MEMBER_SESSION_TTL_SEC
} = require('../../lib/photo-critique/email-link');
const { PATHS, appAbs } = require('../../lib/site-urls');

async function sessionForDemo(sb, data) {
  const invite = await inviteByToken(sb, data.inv);
  if (!invite) throw new Error('not found');
  const gate = uploadGate(invite);
  if (gate === 'revoked' || gate === 'expired' || gate === 'lapsed') throw new Error(gate);
  if (!invite.accepted_at) {
    const out = await completeInviteSignIn(sb, invite);
    return out.session;
  }
  const ttl = isConvertedInvite(invite)
    ? CONVERTED_SESSION_TTL_SEC
    : Math.max(60, Math.floor((new Date(invite.access_expires_at) - Date.now()) / 1000));
  return mintSession({ memberId: invite.member_id, email: invite.email, isAdmin: false }, ttl);
}

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/email-link.js');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const raw = Array.isArray(req.query.t) ? req.query.t[0] : req.query.t;
  const parsed = parseEmailLink(raw);
  if (!parsed) return res.redirect(302, appAbs(PATHS.CRITIQUE_DEMO));
  if (parsed.data.dest === 'invite') {
    return res.redirect(302, fallbackSignInUrl(parsed.data));
  }
  if (parsed.expired) return res.redirect(302, fallbackSignInUrl(parsed.data));
  const sb = getSupabase();
  if (!sb) return res.redirect(302, fallbackSignInUrl(parsed.data));
  try {
    let session;
    if (parsed.data.inv) session = await sessionForDemo(sb, parsed.data);
    else {
      if (!parsed.data.sub) throw new Error('no member');
      session = mintSession({
        memberId: parsed.data.sub,
        email: parsed.data.email,
        isAdmin: false
      }, MEMBER_SESSION_TTL_SEC);
    }
    return res.redirect(302, destWithSession(parsed.data, session));
  } catch (_e) {
    return res.redirect(302, fallbackSignInUrl(parsed.data));
  }
};
