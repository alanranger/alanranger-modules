/** Shared critique-email chrome: dark header, Outlook-safe buttons, no Vercel image URLs. */

const { emailLogoUrl } = require('../site-urls');
const { ALT } = require('../brand-logo');
const { LIFECYCLE_FROM_ADDRESS_DEFAULT } = require('../lifecycleEmailConfig');

const HEADER_BG = '#14171c';
const ACCENT = '#E57200';
const REPLY_TO = 'info@alanranger.com';
const CRITIQUE_FROM = LIFECYCLE_FROM_ADDRESS_DEFAULT;
const CARD_W = 720;
const BTN_W = 320;
const BTN_H = 48;
const TEST_PREFIX = '[TEST] ';
const TEST_BANNER = 'TEST — sent to the test inbox only, not to the customer';

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function isTestSend(opts) {
  const o = opts || {};
  const dest = String(o.to || '').toLowerCase();
  if (dest.includes('+') && dest.endsWith('@alanranger.com')) return true;
  if (o.testRecipient) return true;
  if (o.source === 'booking_thankyou_test') return true;
  if (o.replay) return true;
  if (o.liveEnabled === false) return true;
  return false;
}

function markTestMail(mail, flags) {
  if (!mail || !isTestSend({ to: mail.to, ...(flags || {}) })) return mail;
  const subject = String(mail.subject || '');
  const next = {
    ...mail,
    subject: subject.startsWith(TEST_PREFIX) ? subject : TEST_PREFIX + subject
  };
  if (!String(next.html || '').includes(TEST_BANNER)) {
    const banner = `<p class="ar-test-banner" style="margin:0 0 16px;padding:8px 12px;background:#e8eaed;color:#5f6368;font-size:13px;font-family:Arial,Helvetica,sans-serif;">${esc(TEST_BANNER)}</p>`;
    const injected = String(next.html || '').replace(/(<td class="ar-body"[^>]*>)/, `$1${banner}`);
    next.html = injected.includes(TEST_BANNER) ? injected : banner + (next.html || '');
  }
  if (!String(next.text || '').includes(TEST_BANNER)) {
    next.text = `${TEST_BANNER}\n\n${next.text || ''}`;
  }
  return next;
}

function wrapHtml(title, inner, footer) {
  const foot = footer == null
    ? 'Reply to this email if you\'d like to talk it through with Alan.'
    : footer;
  const logo = emailLogoUrl();
  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="color-scheme" content="light dark"/>
<meta name="supported-color-schemes" content="light dark"/>
<title>${esc(title)}</title>
<!--[if gte mso 9]><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
:root { color-scheme: light dark; }
.ar-body { font-size:16px; line-height:1.5; }
.ar-body h1 { font-size:24px; line-height:1.2; }
@media (prefers-color-scheme: dark) {
  .ar-outer { background:#0e1014 !important; }
  .ar-card { background:#1a1d22 !important; }
  .ar-body, .ar-body h1, .ar-body p, .ar-body td, .ar-body li { color:#f2f4f6 !important; }
}
@media only screen and (max-width:600px) {
  .ar-step { width:50% !important; display:inline-block !important; }
}
@media only screen and (max-width:480px) {
  .ar-stack { display:block !important; width:100% !important; padding-left:0 !important; padding-right:0 !important; }
}
@media only screen and (max-width:380px) {
  .ar-step { width:100% !important; display:block !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:#f3f5f7;">
<table class="ar-outer" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f7;">
<tr><td align="center" style="padding:16px 8px;">
<!--[if mso]>
<table role="presentation" width="${CARD_W}" align="center" cellpadding="0" cellspacing="0"><tr><td width="${CARD_W}">
<![endif]-->
<table class="ar-card" role="presentation" width="${CARD_W}" cellpadding="0" cellspacing="0" style="max-width:${CARD_W}px;width:100%;background:#ffffff;">
<tr><td bgcolor="${HEADER_BG}" style="background:${HEADER_BG};padding:18px 20px;text-align:center;">
<img src="${esc(logo)}" width="150" height="40" alt="${esc(ALT)}" style="display:inline-block;max-width:150px;height:auto;border:0;"/>
</td></tr>
<tr><td class="ar-body" style="padding:28px 24px 10px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#111111;">${inner}</td></tr>
<tr><td style="border-top:1px solid #eceef0;padding:14px 24px 18px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#6a7076;">
${esc(foot)}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

function bulletproofBtn(href, label, primary) {
  const bg = primary ? ACCENT : '#ffffff';
  const color = primary ? '#ffffff' : '#111111';
  const stroke = primary ? 'stroke="f"' : 'strokecolor="#111111"';
  const border = primary ? '' : 'border:1.5px solid #111111;';
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 6px;">
<tr><td align="center">
<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${esc(href)}" style="height:${BTN_H}px;v-text-anchor:middle;width:${BTN_W}px;" arcsize="12%" ${stroke} fillcolor="${bg}">
<w:anchorlock/>
<center style="color:${color};font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;">${esc(label)}</center>
</v:roundrect>
<![endif]-->
<!--[if !mso]><!-->
<a href="${esc(href)}" style="display:inline-block;width:${BTN_W}px;max-width:100%;background:${bg};${border}padding:14px 18px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:${color};text-decoration:none;text-align:center;line-height:20px;">${esc(label)}</a>
<!--<![endif]-->
</td></tr>
<tr><td align="center" style="padding:4px 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;">
<a href="${esc(href)}" style="color:${ACCENT};text-decoration:underline;">${esc(label)}</a>
</td></tr></table>`;
}

function labelBlock(label, body, accent) {
  const bar = accent || ACCENT;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">
<tr><td bgcolor="${bar}" width="4" style="background:${bar};font-size:0;line-height:0;">&nbsp;</td>
<td style="background:#fff6ec;padding:10px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;color:#8a5a1c;padding:0 0 6px;">${esc(label)}</td></tr>
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#111111;">${esc(body)}</td></tr>
</table>
</td></tr></table>`;
}

function thumbImg(url, alt, width) {
  if (!url) return '';
  const w = width || 672;
  return `<img src="${esc(url)}" alt="${esc(alt)}" width="${w}" height="auto" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;"/>`;
}

module.exports = {
  HEADER_BG,
  ACCENT,
  REPLY_TO,
  CRITIQUE_FROM,
  CARD_W,
  BTN_W,
  TEST_PREFIX,
  TEST_BANNER,
  esc,
  wrapHtml,
  bulletproofBtn,
  labelBlock,
  thumbImg,
  isTestSend,
  markTestMail
};
