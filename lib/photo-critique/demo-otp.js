/** Shared 6-digit email OTP helper (demo now; pack-buyer sign-in later). */

const crypto = require('crypto');

const OTP_TTL_MS = 10 * 60 * 1000;

function randomOtp() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code || '')).digest('hex');
}

function otpMatches(code, hash) {
  if (!hash) return false;
  const a = Buffer.from(hashOtp(code));
  const b = Buffer.from(String(hash));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isHarnessEmail(email) {
  const e = String(email || '').toLowerCase();
  return e.endsWith('.test') || e.includes('+demo-pw');
}

function isSmtpE2eEmail(email) {
  return String(email || '').toLowerCase().includes('+smtp-e2e');
}

function isDisposableDemoEmail(email) {
  return isHarnessEmail(email) || isSmtpE2eEmail(email);
}

module.exports = {
  OTP_TTL_MS,
  randomOtp,
  hashOtp,
  otpMatches,
  isHarnessEmail,
  isSmtpE2eEmail,
  isDisposableDemoEmail
};
