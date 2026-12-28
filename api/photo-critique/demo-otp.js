const { getSupabase } = require('../../lib/photo-critique/supabase');
const { setCors, corsAllowed, readBody } = require('../../lib/photo-critique/member-auth');
const { sendOtp, verifyOtp, inviteByToken } = require('../../lib/photo-critique/demo-invite');
const { inviteOtpPeekState } = require('../../lib/photo-critique/demo-otp-mail');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/demo-otp.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });
  const body = readBody(req);
  const action = String(body.action || 'send');
  try {
    if (action === 'peek') {
      const invite = await inviteByToken(sb, body.token);
      if (!invite) return res.status(404).json({ error: 'This invite has ended.' });
      const peek = inviteOtpPeekState(invite);
      return res.status(200).json({
        name: invite.name,
        email: invite.email,
        invite_expires_at: invite.invite_expires_at,
        otp_pending: peek.otp_pending,
        retry_after: peek.retry_after
      });
    }
    if (action === 'send') {
      const out = await sendOtp(sb, body.token, body.email);
      return res.status(200).json(out);
    }
    if (action === 'verify') {
      const out = await verifyOtp(sb, body.token, body.email, body.code);
      return res.status(200).json({
        session: out.session,
        memberId: out.memberId,
        name: out.invite.name,
        email: out.invite.email
      });
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    const status = e.code === 'NOT_FOUND' ? 404 : 400;
    return res.status(status).json({ error: e.message, code: e.code || null });
  }
};
