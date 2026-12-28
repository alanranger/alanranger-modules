/** Branded critique-demo invite: table HTML + plain text. Same SMTP as OTP. */

const { emailInviteStepUrl } = require('../site-urls');
const { esc, wrapHtml, ACCENT, REPLY_TO, CRITIQUE_FROM } = require('./email-chrome');

const INVITE_SUBJECT = 'Try my photo critique — your private demo';
const INVITE_SEND_FAIL = "We couldn't send the invite email just now — please try again in a minute";
const INVITE_RESEND_MS = 10 * 60 * 1000;
const STEP_DISPLAY_W = 216;
const STEP_DISPLAY_H = 288;

function stepUrl(n) {
  return emailInviteStepUrl(n);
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

function inviteCta(link) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
<tr><td align="center" style="padding:12px 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:22px;line-height:1.3;font-weight:bold;color:#111111;">Your private demo</td></tr>
<tr><td align="center" style="padding:4px 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:1.4;">
<a href="${esc(link)}" style="font-size:20px;font-weight:bold;color:${ACCENT};text-decoration:underline;">Open my critique demo</a>
</td></tr>
</table>`;
}

function stepCell(n, title, cap) {
  return `<td class="ar-step" width="33%" valign="top" style="padding:8px 6px;width:33%;">
<img src="${esc(stepUrl(n))}" width="${STEP_DISPLAY_W}" height="${STEP_DISPLAY_H}" alt="Step ${n}: ${esc(title)}" style="display:block;width:100%;max-width:${STEP_DISPLAY_W}px;height:auto;border:1px solid #243041;"/>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;color:#111111;"><strong>${n}. ${esc(title)}</strong></td></tr>
<tr><td style="padding:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;color:#111111;">${esc(cap)}</td></tr></table>
</td>`;
}

function buildInviteHtml(invite, link) {
  const first = String(invite.name || 'there').split(/\s+/)[0];
  const photos = Number(invite.photos_allowed) || 3;
  const caps = stepCaptions(invite);
  const rows = [];
  for (let i = 0; i < 6; i += 3) {
    rows.push(`<tr>${stepCell(i + 1, caps[i][0], caps[i][1])}${stepCell(i + 2, caps[i + 1][0], caps[i + 1][1])}${stepCell(i + 3, caps[i + 2][0], caps[i + 2][1])}</tr>`);
  }
  const inner = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;color:#111111;">Try my photo critique</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;">Hi ${esc(first)}, here's private access to my AI photo critique. Upload up to ${photos} of your own photographs, read the critique, then upload a re-edit of each to see how the feedback helps.</p>
${inviteCta(link)}
<h2 style="margin:0 0 8px;font-size:18px;">How it works</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#444444;">This link only works for ${esc(invite.email)} and lapses on ${esc(invite.lapse_label || '')} if unused.</p>`;
  return wrapHtml(INVITE_SUBJECT, inner, 'Questions? Just reply to this email');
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
    'Your private demo',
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
  return sendLifecycleMail({
    ...built,
    from: `"Alan Ranger Photography" <${CRITIQUE_FROM}>`,
    confirmMailbox: true
  });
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
  STEP_DISPLAY_W,
  STEP_DISPLAY_H,
  REPLY_TO,
  stepCaptions,
  buildInviteEmail,
  buildInviteHtml,
  assertInviteResendAllowed,
  deliverInviteMail,
  logInviteSend
};
