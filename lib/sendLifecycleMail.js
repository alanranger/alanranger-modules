/**
 * Lifecycle SMTP send with honest acceptance.
 *
 * Nodemailer generates messageId locally before Gmail has accepted anything.
 * SMTP accepted[] + 250 is the delivery truth for this mailbox.
 * Gmail Sent / All Mail Message-ID lookup is a soft bonus only — IMAP often
 * misses BCC'd Academy sends even when the recipient (and Outlook) got them.
 */

const nodemailer = require("nodemailer");
const { isProtectedAccount } = require("./academy-pricing");
const { LIFECYCLE_BCC, lifecycleSmtpIdentity } = require("./lifecycleEmailConfig");
const { isProtectedAccount } = require("./academy-pricing");
const { htmlFromMarkdown, plainTextFromMarkdown } = require("./emailHtml");
const { confirmMessageIdInSent } = require("./gmailSentVerify");

function smtpConfig() {
  return lifecycleSmtpIdentity();
}

function normalizeAddr(value) {
  return String(value || "").trim().toLowerCase();
}

function acceptedIncludes(accepted, email) {
  const want = normalizeAddr(email);
  return (accepted || []).some((a) => normalizeAddr(a) === want);
}

async function softConfirmInMailbox(messageId) {
  try {
    return await confirmMessageIdInSent(messageId, {
      attempts: 2,
      delayMs: 900,
      mailboxes: ["sent", "all"],
    });
  } catch (err) {
    return { ok: false, found: false, error: err.message || String(err) };
  }
}

async function sendLifecycleMail({
  to, subject, bodyMd, bcc = LIFECYCLE_BCC, html, text, replyTo, confirmMailbox = true, from,
  source, live_enabled, test_recipient, replay, listUnsubscribeUrl, memberId,
}) {
  if (isProtectedAccount({ email: to, memberId })) {
    return {
      skipped: true,
      messageId: null,
      accepted: [],
      rejected: [],
      response: 'skipped_internal',
      deliveryStatus: 'skipped_internal',
      gmailVerified: false,
      imapNote: 'internal_test_account'
    };
  }

  const cfg = smtpConfig();
  if (!cfg.user || !cfg.pass) {
    throw new Error("Email SMTP not configured (ORPHANED_EMAIL_SMTP_USER/PASSWORD)");
  }
  if (!test_recipient && isProtectedAccount({ email: to, memberId })) {
    return {
      suppressed: true,
      reason: "internal_test_account",
      accepted: [],
      messageId: null,
      deliveryStatus: "suppressed_internal",
    };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });

  try {
    const mailText = text != null ? text : plainTextFromMarkdown(bodyMd || '');
    const mailHtml = html != null ? html : htmlFromMarkdown(bodyMd || '');
    const { markTestMail } = require('./photo-critique/email-chrome');
    const marked = markTestMail(
      { to, subject, html: mailHtml, text: mailText },
      { source, liveEnabled: live_enabled, testRecipient: test_recipient, replay }
    );
    const headers = {};
    if (listUnsubscribeUrl) {
      headers["List-Unsubscribe"] = `<${listUnsubscribeUrl}>`;
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }
    const info = await transporter.sendMail({
      from: from || cfg.fromHeader,
      to,
      bcc: bcc || undefined,
      replyTo: replyTo || undefined,
      subject: marked.subject,
      text: marked.text,
      html: marked.html,
      headers,
    });

    const accepted = info.accepted || [];
    const rejected = info.rejected || [];
    const response = String(info.response || "");
    const messageId = info.messageId;

    if (!acceptedIncludes(accepted, to)) {
      const err = new Error(
        "SMTP did not accept primary recipient " + to
          + " (accepted=" + JSON.stringify(accepted)
          + "; rejected=" + JSON.stringify(rejected)
          + "; response=" + response + ")"
      );
      err.smtp = { accepted, rejected, response, messageId };
      err.deliveryStatus = "smtp_rejected";
      throw err;
    }
    if (!/^250\b/.test(response)) {
      const err = new Error("SMTP response was not 250 OK: " + (response || "(empty)"));
      err.smtp = { accepted, rejected, response, messageId };
      err.deliveryStatus = "smtp_bad_response";
      throw err;
    }

    const gmail = confirmMailbox
      ? await softConfirmInMailbox(messageId)
      : { ok: false, found: false, error: "skipped" };
    const deliveryStatus = gmail.ok && gmail.found ? "gmail_verified" : "smtp_accepted";

    return {
      messageId,
      accepted,
      rejected,
      response,
      deliveryStatus,
      gmailVerified: deliveryStatus === "gmail_verified",
      imapNote: gmail.ok && gmail.found ? null : (gmail.error || "not found in Sent/All Mail"),
      fromAddress: cfg.fromAddress,
    };
  } finally {
    try { transporter.close(); } catch (_e) { /* ignore */ }
  }
}

module.exports = {
  smtpConfig,
  sendLifecycleMail,
  acceptedIncludes,
  normalizeAddr,
};
