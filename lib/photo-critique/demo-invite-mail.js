/** Branded critique-demo invite: table HTML + plain text. Same SMTP as OTP. */

const { appAbs, PATHS } = require('../site-urls');
const { WHITE_SRC, ALT } = require('../brand-logo');

const INVITE_SUBJECT = 'Try my photo critique — your private demo';
const INVITE_SEND_FAIL = "We couldn't send the invite email just now — please try again in a minute";
const INVITE_RESEND_MS = 10 * 60 * 1000;
const REPLY_TO = 'info@alanranger.com';

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function stepUrl(n) {
  return appAbs(`${PATHS.CRITIQUE_DEMO_INVITE_EMAIL_STEPS}/step-${n}.jpg`);
}

function logoUrl() {
  return appAbs(WHITE_SRC);
}

function ukDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London'
  });
}

function stepCaptions(invite) {
  const photos = Number(invite.photos_allowed) || 3;
  const days = Number(invite.access_days) || 30;
  const accessEnd = invite.access_expires_at
    ? ukDate(invite.access_expires_at)
    : `${days} days after you sign in`;
  return [
    ['Your invitation', 'This email, with the link tied to your address.'],
    ['Sign in with a code', 'We email you a 6-digit code (check spam/junk). No password, card or newsletter.'],
    ['Your demo home', `${photos} photos, ${days} days; drop a JPG and say what you were trying to show.`],
    ['The critique', 'The main issue plus ranked edits to try.'],
    ['Re-edit compared', 'Upload your re-edit to see what changed.'],
    ['At the limit', `Your critiques stay readable until ${accessEnd}, then they're deleted.`]
  ];
}

function stepCell(n, title, cap) {
  return `<td class="stack" width="50%" valign="top" style="padding:8px 10px;width:50%;">
<img src="${esc(stepUrl(n))}" width="260" alt="Step ${n}: ${esc(title)}" style="display:block;width:100%;max-width:260px;height:auto;border:1px solid #243041;border-radius:12px;"/>
<p style="margin:8px 0 0;font-size:13px;line-height:1.4;color:#111;"><strong>${n}. ${esc(title)}</strong><br/>${esc(cap)}</p>
</td>`;
}

function buildInviteHtml(invite, link) {
  const first = String(invite.name || 'there').split(/\s+/)[0];
  const photos = Number(invite.photos_allowed) || 3;
  const caps = stepCaptions(invite);
  const rows = [];
  for (let i = 0; i < 6; i += 2) {
    rows.push(`<tr>${stepCell(i + 1, caps[i][0], caps[i][1])}${stepCell(i + 2, caps[i + 1][0], caps[i + 1][1])}</tr>`);
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(INVITE_SUBJECT)}</title>
<style>
@media only screen and (max-width:600px){
  .stack{display:block !important;width:100% !important;}
}
</style>
</head>
<body style="margin:0;padding:0;background:#f3f5f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f7;">
<tr><td align="center" style="padding:16px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;">
<tr><td style="background:#00a862;padding:18px 20px;text-align:center;">
<img src="${esc(logoUrl())}" width="150" alt="${esc(ALT)}" style="display:inline-block;max-width:150px;height:auto;"/>
</td></tr>
<tr><td style="padding:24px 24px 8px;font-family:Arial,Helvetica,sans-serif;color:#111;">
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;color:#111;">Try my photo critique</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;">Hi ${esc(first)}, here's private access to my AI photo critique. Upload up to ${photos} of your own photographs, read the critique, then upload a re-edit of each to see how the feedback helps.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 12px;">
<tr><td style="background:#00a862;border-radius:8px;">
<a href="${esc(link)}" style="display:inline-block;padding:14px 22px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">Open my critique demo</a>
</td></tr>
</table>
<p style="margin:0 0 20px;font-size:14px;"><a href="${esc(link)}" style="color:#00a862;">Open my critique demo</a></p>
<h2 style="margin:0 0 8px;font-size:18px;">How it works</h2>
</td></tr>
<tr><td style="padding:0 14px 8px;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table>
</td></tr>
<tr><td style="padding:8px 24px 28px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#444;">
<p style="margin:0 0 10px;">This link only works for ${esc(invite.email)} and lapses on ${esc(invite.lapse_label || '')} if unused.</p>
<p style="margin:0;">Questions? Just reply to this email</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function buildInviteText(invite, link) {
  const first = String(invite.name || 'there').split(/\s+/)[0];
  const photos = Number(invite.photos_allowed) || 3;
  const caps = stepCaptions(invite);
  const steps = caps.map((c, i) => `${i + 1}. ${c[0]} — ${c[1]}`).join('\n');
  return [
    'Try my photo critique',
    '',
    `Hi ${first}, here's private access to my AI photo critique. Upload up to ${photos} of your own photographs, read the critique, then upload a re-edit of each to see how the feedback helps.`,
    '',
    `Open my critique demo: ${link}`,
    '',
    'How it works',
    steps,
    '',
    `This link only works for ${invite.email} and lapses on ${invite.lapse_label || ''} if unused.`,
    'Questions? Just reply to this email'
  ].join('\n');
}

function buildInviteEmail(invite, link) {
  const row = {
    ...invite,
    lapse_label: invite.lapse_label || ukDate(invite.invite_expires_at)
  };
  return {
    to: invite.email,
    subject: INVITE_SUBJECT,
    html: buildInviteHtml(row, link),
    text: buildInviteText(row, link),
    replyTo: REPLY_TO,
    bcc: []
  };
}

function assertInviteResendAllowed(invite, now) {
  const last = invite.invite_sent_at ? new Date(invite.invite_sent_at).getTime() : 0;
  if (last && now - last < INVITE_RESEND_MS) {
    const wait = Math.ceil((INVITE_RESEND_MS - (now - last)) / 1000);
    const err = new Error(`Please wait ${wait} seconds before resending.`);
    err.code = 'INVITE_COOLDOWN';
    err.retryAfter = wait;
    throw err;
  }
}

async function deliverInviteMail(invite, link) {
  const { sendLifecycleMail } = require('../sendLifecycleMail');
  const built = buildInviteEmail(invite, link);
  return sendLifecycleMail(built);
}

function logInviteSend(invite, mail, error) {
  const payload = {
    invite_id: invite.id,
    ts: new Date().toISOString(),
    ok: !error
  };
  if (error) {
    payload.error = String(error.message || error).slice(0, 240);
    console.error('[critique-invite]', JSON.stringify(payload));
    return;
  }
  payload.provider = 'gmail-smtp';
  payload.message_id = (mail && mail.messageId) || null;
  console.log('[critique-invite]', JSON.stringify(payload));
}

module.exports = {
  INVITE_SUBJECT,
  INVITE_SEND_FAIL,
  INVITE_RESEND_MS,
  REPLY_TO,
  stepCaptions,
  buildInviteEmail,
  buildInviteHtml,
  assertInviteResendAllowed,
  deliverInviteMail,
  logInviteSend
};
