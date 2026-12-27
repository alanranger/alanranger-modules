/** Demo OTP mail: Gmail SMTP via lifecycle identity, fail-closed, rate-limited. */

const OTP_SUBJECT = 'Your Alan Ranger critique demo code';
const OTP_SEND_FAIL = "We couldn't send your code just now — please try again in a minute";
const OTP_RESEND_MS = 60 * 1000;
const OTP_HOUR_MS = 60 * 60 * 1000;
const OTP_HOUR_MAX = 5;

function otpSendWindow(invite, now) {
  const started = invite.otp_hour_started_at ? new Date(invite.otp_hour_started_at).getTime() : 0;
  if (!started || now - started >= OTP_HOUR_MS) {
    return { startedAt: new Date(now).toISOString(), count: 0 };
  }
  return { startedAt: invite.otp_hour_started_at, count: Number(invite.otp_sends_in_hour) || 0 };
}

function otpRetryAfter(invite, now) {
  const last = invite && invite.otp_last_sent_at ? new Date(invite.otp_last_sent_at).getTime() : 0;
  if (!last) return 0;
  return Math.max(0, Math.ceil((OTP_RESEND_MS - (now - last)) / 1000));
}

function inviteOtpPeekState(invite, now = Date.now()) {
  const pending = !!(
    invite
    && invite.otp_hash
    && invite.otp_expires_at
    && new Date(invite.otp_expires_at).getTime() > now
  );
  return {
    otp_pending: pending,
    retry_after: pending ? otpRetryAfter(invite, now) : 0
  };
}

function assertOtpResendAllowed(invite, now) {
  const last = invite.otp_last_sent_at ? new Date(invite.otp_last_sent_at).getTime() : 0;
  if (last && now - last < OTP_RESEND_MS) {
    const wait = Math.ceil((OTP_RESEND_MS - (now - last)) / 1000);
    const err = new Error(`Please wait ${wait} seconds for a new code.`);
    err.code = 'OTP_COOLDOWN';
    err.retryAfter = wait;
    throw err;
  }
  const win = otpSendWindow(invite, now);
  if (win.count >= OTP_HOUR_MAX) {
    const err = new Error('Too many codes this hour. Try again later.');
    err.code = 'OTP_RATE';
    err.retryAfter = 60;
    throw err;
  }
  return win;
}

function logOtpSend(invite, mail, error) {
  const payload = {
    invite_id: invite.id,
    ts: new Date().toISOString(),
    ok: !error
  };
  if (error) {
    payload.error = String(error.message || error).slice(0, 240);
    console.error('[critique-otp]', JSON.stringify(payload));
    return;
  }
  payload.provider = 'gmail-smtp';
  payload.message_id = (mail && mail.messageId) || null;
  payload.delivery = (mail && mail.deliveryStatus) || null;
  console.log('[critique-otp]', JSON.stringify(payload));
}

async function deliverOtpMail(invite, code) {
  const { sendLifecycleMail } = require('../sendLifecycleMail');
  const { wrapHtml, CRITIQUE_FROM, REPLY_TO, esc } = require('./email-chrome');
  const first = String(invite.name || '').split(/\s+/)[0] || 'there';
  const inner = `
<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">Hi ${esc(first)},</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;color:#6a7076;padding:0 0 6px;">Your 6-digit code</td>
</tr><tr>
<td style="font-family:Arial,Helvetica,sans-serif;font-size:28px;letter-spacing:6px;font-weight:bold;color:#111111;padding:0 0 12px;">${code}</td>
</tr></table>
<p style="margin:0 0 8px;font-size:16px;line-height:1.5;">It expires in 10 minutes.</p>
<p style="margin:0;font-size:16px;line-height:1.5;">No password, no card, no newsletter.</p>`;
  return sendLifecycleMail({
    to: invite.email,
    subject: OTP_SUBJECT,
    html: wrapHtml(OTP_SUBJECT, inner, 'Questions? Just reply to this email'),
    text: `Hi ${first},\n\nYour 6-digit code is ${code}. It expires in 10 minutes.\n\nNo password, no card, no newsletter.`,
    replyTo: REPLY_TO,
    from: `"Alan Ranger Photography" <${CRITIQUE_FROM}>`,
    bcc: [],
    confirmMailbox: false
  });
}

module.exports = {
  OTP_SUBJECT,
  OTP_SEND_FAIL,
  OTP_RESEND_MS,
  OTP_HOUR_MAX,
  otpSendWindow,
  otpRetryAfter,
  inviteOtpPeekState,
  assertOtpResendAllowed,
  logOtpSend,
  deliverOtpMail
};
