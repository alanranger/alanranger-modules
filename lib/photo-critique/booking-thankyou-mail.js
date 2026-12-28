/** Booking thank-you emails 1 / 2 / 2b. Live chrome, mockup wording. */

const { emailInviteStepUrl, GOOGLE_REVIEW_URL, ZOOM_LESSON_URL } = require('../site-urls');
const { emailLinkUrl } = require('./email-link');
const {
  esc, wrapHtml, bulletproofBtn, labelBlock, REPLY_TO, CRITIQUE_FROM, ACCENT
} = require('./email-chrome');

function firstName(name) {
  return String(name || 'there').split(/\s+/)[0];
}

function ukDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London'
  });
}

function weekday(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Europe/London' });
}

function mailTo(invite) {
  return String(invite.test_recipient || invite.email || '').trim().toLowerCase();
}

function ttlSec(invite) {
  const end = invite.access_expires_at ? new Date(invite.access_expires_at).getTime() : 0;
  return Math.max(60, Math.floor((end - Date.now()) / 1000) || 7 * 24 * 60 * 60);
}

function claimHref(invite, dest) {
  return emailLinkUrl({
    memberId: invite.member_id || null,
    email: invite.email,
    dest,
    inviteToken: invite.token,
    ttlSec: ttlSec(invite)
  });
}

function stepRow() {
  const caps = ['Upload a photo', 'Get my critique', 'Re-edit and compare'];
  const cells = [3, 4, 5].map((n, i) => `<td class="ar-step" width="33%" valign="top" style="padding:8px 6px;width:33%;">
<img src="${esc(emailInviteStepUrl(n))}" width="200" height="267" alt="${esc(caps[i])}" style="display:block;width:100%;max-width:200px;height:auto;border:1px solid #243041;"/>
<table role="presentation" width="100%"><tr><td style="padding:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#111111;">${esc(caps[i])}</td></tr></table>
</td>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${cells.join('')}</table>`;
}

function bookedBox(product, when) {
  const whenLine = when ? `<br/><span style="font-size:13px;color:#6a7076;">${esc(when)}</span>` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #e3e5e8;">
<tr><td style="padding:10px 12px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6a7076;">You've booked</td></tr>
<tr><td style="padding:0 12px 10px;font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#111111;">${esc(product)}${whenLine}</td></tr>
</table>`;
}

function buildEmail1(invite) {
  const first = firstName(invite.name);
  const until = ukDate(invite.access_expires_at);
  const when = invite.event_date ? ukDate(invite.event_date) : '';
  const href = claimHref(invite, 'home');
  const inner = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;color:#111111;">Thank you, ${esc(first)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">I'm really looking forward to seeing you on the workshop. As a thank-you, here's a free critique of one of your photographs, plus a critique of your re-edit.</p>
${bookedBox(invite.product_title || 'Your booking', when)}
${labelBlock('Your thank-you', `1 photo critique + 1 re-edit critique. Use it on any photo you like, now or after the workshop. Valid until ${until}.`)}
${stepRow()}
${bulletproofBtn(href, 'Claim my free critique', true)}
<p style="margin:0 0 8px;font-size:13px;color:#5a6066;">The link signs you straight in. No account or password needed.</p>`;
  return {
    to: mailTo(invite),
    subject: "Thank you for booking, here's a free critique from me",
    html: wrapHtml(
      "Thank you for booking, here's a free critique from me",
      inner,
      "Your joining instructions will follow separately. Reply to this email if you've any questions about the workshop."
    ),
    text: [
      `Thank you, ${first}`,
      '',
      "I'm really looking forward to seeing you on the workshop. As a thank-you, here's a free critique of one of your photographs, plus a critique of your re-edit.",
      '',
      `You've booked: ${invite.product_title || 'Your booking'}${when ? ` · ${when}` : ''}`,
      `1 photo critique + 1 re-edit critique. Valid until ${until}.`,
      '',
      `Claim my free critique: ${href}`,
      'The link signs you straight in.'
    ].join('\n'),
    replyTo: REPLY_TO
  };
}

function afterEventLinks() {
  return `
<p style="margin:16px 0 8px;font-size:16px;line-height:1.5;">Want to go through your photos from the day together? Book a 1-2-1 Zoom lesson to review your images.</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;"><a href="${esc(ZOOM_LESSON_URL)}" style="color:${ACCENT};text-decoration:underline;">Book a Zoom lesson →</a></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid #eceef0;font-size:0;line-height:0;padding:0;">&nbsp;</td></tr></table>
<p style="margin:16px 0 8px;font-size:16px;line-height:1.5;">Enjoyed the day? A quick Google review helps other photographers find me.</p>
<p style="margin:0 0 8px;font-size:16px;line-height:1.5;"><a href="${esc(GOOGLE_REVIEW_URL)}" style="color:${ACCENT};text-decoration:underline;">Leave a Google review →</a></p>`;
}

function afterEventText() {
  return [
    '',
    'Want to go through your photos from the day together? Book a 1-2-1 Zoom lesson to review your images.',
    `Book a Zoom lesson: ${ZOOM_LESSON_URL}`,
    '',
    'Enjoyed the day? A quick Google review helps other photographers find me.',
    `Leave a Google review: ${GOOGLE_REVIEW_URL}`
  ].join('\n');
}

function buildEmail2(invite) {
  const first = firstName(invite.name);
  const day = weekday(invite.event_date) || 'the workshop';
  const until = ukDate(invite.access_expires_at);
  const href = claimHref(invite, 'home');
  const inner = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;color:#111111;">Thanks for coming, ${esc(first)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">I hope you enjoyed the woodland walk. Now's the perfect time to use your free critique: pick your favourite shot from the day and I'll tell you what's working and what to try next.</p>
${labelBlock('Still waiting for you', `1 photo critique + 1 re-edit critique. Valid until ${until}.`)}
${bulletproofBtn(href, `Critique my photo from ${day}`, true)}
<p style="margin:0 0 8px;font-size:13px;color:#5a6066;">The link signs you straight in.</p>
${afterEventLinks()}`;
  return {
    to: mailTo(invite),
    subject: `Got a favourite from ${day}?`,
    html: wrapHtml(`Got a favourite from ${day}?`, inner, "Reply to this email if you'd like to talk through your photos from the day."),
    text: [
      `Thanks for coming, ${first}`,
      '',
      `Got a favourite from ${day}?`,
      `1 photo + 1 re-edit. Valid until ${until}.`,
      '',
      `Critique my photo from Saturday: ${href}`,
      afterEventText()
    ].join('\n'),
    replyTo: REPLY_TO
  };
}

function buildEmail2b(invite) {
  const first = firstName(invite.name);
  const day = weekday(invite.event_date) || 'the workshop';
  const packs = claimHref(invite, 'packs');
  const open = claimHref(invite, 'home');
  const inner = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;color:#111111;">Thanks for coming, ${esc(first)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">I hope you enjoyed the woodland walk. If you'd like my view on more of your photos from the day, critique packs start at £12 for 5.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">
<tr>
<td width="33%" align="center" style="border:1px solid #e3e5e8;padding:8px;font-family:Arial,Helvetica,sans-serif;"><b style="font-size:16px;">5</b><br/>£12</td>
<td width="33%" align="center" style="border:1px solid #e3e5e8;padding:8px;font-family:Arial,Helvetica,sans-serif;"><b style="font-size:16px;">12</b><br/>£25</td>
<td width="33%" align="center" style="border:1px solid #e3e5e8;padding:8px;font-family:Arial,Helvetica,sans-serif;"><b style="font-size:16px;">25</b><br/>£45</td>
</tr>
</table>
${bulletproofBtn(packs, 'See critique packs', true)}
${bulletproofBtn(open, 'Open my free critique', false)}
<p style="margin:8px 0 0;font-size:13px;color:#5a6066;">Packs last 12 months · Use them any time</p>
${afterEventLinks()}`;
  return {
    to: mailTo(invite),
    subject: `Thanks for ${day}, and a next step`,
    html: wrapHtml(`Thanks for ${day}, and a next step`, inner, "Reply to this email if you'd like to talk through your photos from the day."),
    text: [
      `Thanks for coming, ${first}`,
      '',
      'Critique packs: 5 / £12 · 12 / £25 · 25 / £45',
      `See critique packs: ${packs}`,
      `Open my free critique: ${open}`,
      afterEventText()
    ].join('\n'),
    replyTo: REPLY_TO
  };
}

async function sendBookingMail(built) {
  const { sendLifecycleMail } = require('../sendLifecycleMail');
  return sendLifecycleMail({
    ...built,
    from: `"Alan Ranger Photography" <${CRITIQUE_FROM}>`,
    confirmMailbox: true
  });
}

module.exports = {
  firstName,
  ukDate,
  weekday,
  mailTo,
  buildEmail1,
  buildEmail2,
  buildEmail2b,
  sendBookingMail
};
