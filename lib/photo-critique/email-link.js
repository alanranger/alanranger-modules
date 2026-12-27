/** 7-day HMAC tokens for critique email buttons. No secrets in the URL. */

const crypto = require('crypto');
const { appAbs, PATHS, isAllowedAppReturn, CRITIQUE_PAGE_URL } = require('../site-urls');
const { sessionSecret } = require('./member-auth');

const PREFIX = 'el.';
const TTL_SEC = 7 * 24 * 60 * 60;
const MEMBER_SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const DESTS = new Set(['reedit', 'result', 'home', 'invite', 'packs']);

function mintEmailLink({ memberId, email, dest, critiqueId, inviteToken, ttlSec }) {
  const secret = sessionSecret();
  if (!secret) throw new Error('CRITIQUE_SESSION_SECRET or MEMBERSTACK_SECRET_KEY required');
  if (!DESTS.has(dest)) throw new Error('Unknown email-link dest');
  const exp = Math.floor(Date.now() / 1000) + (ttlSec != null ? ttlSec : TTL_SEC);
  const body = {
    v: 1,
    sub: memberId || null,
    email: email || null,
    dest,
    id: critiqueId || null,
    inv: inviteToken || null,
    exp
  };
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${PREFIX}${payload}.${sig}`;
}

function parseEmailLink(token) {
  const secret = sessionSecret();
  if (!secret || !token || !String(token).startsWith(PREFIX)) return null;
  const raw = String(token).slice(PREFIX.length);
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expect = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch (_e) {
    return null;
  }
  if (!data || data.v !== 1 || !DESTS.has(data.dest)) return null;
  const expired = !data.exp || data.exp < Math.floor(Date.now() / 1000);
  return { data, expired };
}

function readEmailLink(token) {
  const parsed = parseEmailLink(token);
  if (!parsed || parsed.expired) return null;
  return parsed.data;
}

function destPath(data) {
  if (data.dest === 'reedit' && data.id) {
    return appAbs(`${PATHS.CRITIQUE_TOOL}?parent=${encodeURIComponent(data.id)}${data.inv ? '&demo=1' : ''}`);
  }
  if (data.dest === 'result' && data.id) {
    return appAbs(`${PATHS.CRITIQUE_TOOL}/${encodeURIComponent(data.id)}`);
  }
  if (data.dest === 'invite') {
    return appAbs(`${PATHS.CRITIQUE_TOOL}?demo=1`);
  }
  if (data.dest === 'packs') {
    return appAbs(`${PATHS.CRITIQUE_TOOL}?buy=1${data.inv ? '&demo=1' : ''}`);
  }
  return appAbs(data.inv ? `${PATHS.CRITIQUE_TOOL}?demo=1` : PATHS.CRITIQUE_TOOL);
}

function destWithSession(data, session) {
  const u = new URL(destPath(data));
  u.searchParams.set('session', session);
  if (data.inv) u.searchParams.set('demo', '1');
  return u.toString();
}

function fallbackSignInUrl(data) {
  if (!data) return appAbs(PATHS.CRITIQUE_DEMO);
  if (!data.inv) {
    const dest = destPath(data);
    if (!isAllowedAppReturn(dest)) return CRITIQUE_PAGE_URL;
    return `${CRITIQUE_PAGE_URL}?return=${encodeURIComponent(dest)}`;
  }
  const q = new URLSearchParams();
  q.set('invite', data.inv);
  if (data.dest === 'reedit' && data.id) q.set('parent', data.id);
  if (data.dest === 'result' && data.id) q.set('next', `${PATHS.CRITIQUE_TOOL}/${encodeURIComponent(data.id)}`);
  return appAbs(`${PATHS.CRITIQUE_DEMO}?${q}`);
}

function emailLinkUrl(opts) {
  const t = mintEmailLink(opts);
  return appAbs(`/api/photo-critique/email-link?t=${encodeURIComponent(t)}`);
}

module.exports = {
  PREFIX,
  TTL_SEC,
  MEMBER_SESSION_TTL_SEC,
  mintEmailLink,
  parseEmailLink,
  readEmailLink,
  destPath,
  destWithSession,
  fallbackSignInUrl,
  emailLinkUrl
};
