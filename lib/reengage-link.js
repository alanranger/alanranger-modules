/**
 * Signed REWIND20 email links + unsubscribe URLs (shared by win-back webhooks).
 */

const crypto = require("crypto");
const { DASHBOARD_URL: SITE_DASHBOARD_URL } = require("./site-urls");

const DASHBOARD_URL =
  process.env.ACADEMY_UPGRADE_URL || SITE_DASHBOARD_URL;
const API_BASE_URL =
  process.env.ACADEMY_API_BASE_URL || "https://alanranger-modules.vercel.app";
const REENGAGE_REDIRECT_URL = `${API_BASE_URL}/api/academy/reengage-redirect`;
const REENGAGE_CHECKOUT_URL = `${API_BASE_URL}/api/academy/reengage-checkout`;
const REENGAGE_TOKEN_VERSION = 1;
const WINDOW_DAYS = 7;
const DAY_MS = 86400000;

function reengageLinkSecret() {
  return process.env.REENGAGE_LINK_SECRET || process.env.ORPHANED_WEBHOOK_SECRET || "";
}

/** @deprecated Tokens are signature-only; kept for coupon copy date formatting callers. */
function computeTokenExpiryMs(sendAtMs = Date.now(), offerWindowDays = WINDOW_DAYS) {
  return sendAtMs + offerWindowDays * DAY_MS;
}

function decodeReengageTokenPayload(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    return JSON.parse(base64UrlDecode(parts[0]));
  } catch {
    return null;
  }
}

function generateUnsubToken() {
  return crypto.randomBytes(24).toString("hex");
}

function buildUnsubUrl(token) {
  return `${API_BASE_URL}/api/academy/reengagement-unsubscribe?token=${encodeURIComponent(token)}`;
}

function base64UrlEncode(input) {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlDecode(input) {
  const pad = 4 - (input.length % 4 || 4);
  const padded = input + (pad < 4 ? "=".repeat(pad) : "");
  const norm = padded.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(norm, "base64").toString("utf8");
}

function safeEqual(a, b) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function signReengageToken(memberId, email, _expiresAtMsIgnored, couponCode = null) {
  const secret = reengageLinkSecret();
  if (!secret) return null;
  const payload = { v: REENGAGE_TOKEN_VERSION, mid: memberId, em: email || null };
  if (couponCode) payload.c = String(couponCode);
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${payloadB64}.${sig}`;
}

function sanitizeReengageToken(raw) {
  let token = String(raw || "").trim();
  // Email clients sometimes append markdown link closers to auto-detected URLs.
  token = token.replace(/[\)*\s]+$/g, "");
  return token;
}

function verifyReengageToken(token) {
  const secret = reengageLinkSecret();
  if (!secret) return { ok: false, reason: "no_secret" };
  token = sanitizeReengageToken(token);
  if (!token) return { ok: false, reason: "no_token" };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  if (!safeEqual(sig, expectedSig)) return { ok: false, reason: "bad_signature" };
  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return { ok: false, reason: "bad_payload" };
  }
  return { ok: true, payload };
}

function buildPersonalUpgradeUrl(memberId, email, _windowExpiresAtMsIgnored, couponCode = null) {
  const token = signReengageToken(memberId, email, null, couponCode);
  if (!token) return DASHBOARD_URL;
  // Direct Stripe Checkout: signed token → server creates session → checkout.stripe.com
  return `${REENGAGE_CHECKOUT_URL}?t=${encodeURIComponent(token)}`;
}

function buildPersonalMonthlyUrl(memberId, email) {
  const token = signReengageToken(memberId, email, null, null);
  if (!token) return `${DASHBOARD_URL}?plan=monthly`;
  return `${REENGAGE_CHECKOUT_URL}?t=${encodeURIComponent(token)}&plan=monthly`;
}

function formatCouponExpiryDate(sendMs, windowDays = WINDOW_DAYS) {
  const expiryMs = sendMs + windowDays * DAY_MS;
  return new Date(expiryMs).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

module.exports = {
  DASHBOARD_URL,
  WINDOW_DAYS,
  DAY_MS,
  computeTokenExpiryMs,
  decodeReengageTokenPayload,
  REENGAGE_REDIRECT_URL,
  REENGAGE_CHECKOUT_URL,
  generateUnsubToken,
  buildUnsubUrl,
  signReengageToken,
  sanitizeReengageToken,
  verifyReengageToken,
  buildPersonalUpgradeUrl,
  buildPersonalMonthlyUrl,
  formatCouponExpiryDate,
};
