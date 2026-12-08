/**
 * Verified identity for Photo Critique only.
 * Accepts: Memberstack Bearer token (verifyToken), or a short-lived HMAC session
 * issued by POST /api/photo-critique/session after that check.
 * Never trusts body/query/X-Memberstack-Id as identity.
 */
const crypto = require('crypto');
const memberstackAdmin = require('@memberstack/admin');
const { getMemberstackToken } = require('../../api/admin/_auth');
const { getSupabase } = require('./supabase');

const ALLOWED_ORIGINS = new Set([
  'https://www.alanranger.com',
  'https://alanranger.com',
  'https://alanranger-modules.vercel.app'
]);

const SESSION_TTL_SEC = 2 * 60 * 60;
const ADMIN_SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const ADMIN_SESSION_VER_KEY = 'admin_session_ver';
const SESSION_PREFIX = 'critique_session.';

function sessionSecret() {
  return process.env.CRITIQUE_SESSION_SECRET || process.env.MEMBERSTACK_SECRET_KEY || '';
}

function adminEmails() {
  return (process.env.ADMIN_EMAILS || 'info@alanranger.com,marketing@alanranger.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminMember(memberData) {
  const email = (memberData?.auth?.email || memberData?.email || '').toLowerCase();
  if (adminEmails().includes(email)) return true;
  const adminPlanId = process.env.ADMIN_PLAN_ID;
  if (!adminPlanId) return false;
  return (memberData.planConnections || []).some((pc) => pc.planId === adminPlanId);
}

async function currentAdminSessionVer() {
  try {
    const sb = getSupabase();
    if (!sb) return 1;
    const { data } = await sb
      .from('academy_config')
      .select('value_text')
      .eq('key', ADMIN_SESSION_VER_KEY)
      .maybeSingle();
    const n = Number.parseInt(String(data && data.value_text ? data.value_text : ''), 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  } catch (_e) {
    return 1;
  }
}

async function bumpAdminSessionVer() {
  const sb = getSupabase();
  if (!sb) throw new Error('Database not configured');
  const next = (await currentAdminSessionVer()) + 1;
  const { error } = await sb.from('academy_config').upsert({
    key: ADMIN_SESSION_VER_KEY,
    value_text: String(next),
    description: 'Admin HMAC session generation; bump to sign out all admin sessions',
    updated_at: new Date().toISOString()
  }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
  return next;
}

/** Mint an HMAC session. Admin tokens default to 30 days; member tokens stay 2 hours. */
function mintSession({ memberId, email, isAdmin, av }, ttlSec) {
  const secret = sessionSecret();
  if (!secret) throw new Error('CRITIQUE_SESSION_SECRET or MEMBERSTACK_SECRET_KEY required');
  const ttl = ttlSec != null ? ttlSec : (isAdmin ? ADMIN_SESSION_TTL_SEC : SESSION_TTL_SEC);
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const body = {
    sub: memberId,
    email: email || null,
    admin: !!isAdmin,
    exp
  };
  if (isAdmin) body.av = av == null ? 1 : av;
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${SESSION_PREFIX}${payload}.${sig}`;
}

function readSession(token) {
  const secret = sessionSecret();
  if (!secret || !token || !String(token).startsWith(SESSION_PREFIX)) return null;
  const raw = String(token).slice(SESSION_PREFIX.length);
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
  if (!data?.sub || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
  return {
    memberId: data.sub,
    email: data.email || null,
    isAdmin: !!data.admin,
    av: data.av == null ? 1 : data.av,
    exp: data.exp,
    member: { id: data.sub, email: data.email },
    via: 'session'
  };
}

function bearerOf(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const sessionHeader = req.headers['x-critique-session'];
  if (sessionHeader) return String(sessionHeader).trim();
  return getMemberstackToken(req);
}

async function verifyMemberstackToken(token) {
  if (!process.env.MEMBERSTACK_SECRET_KEY) {
    const err = new Error('MEMBERSTACK_SECRET_KEY not configured');
    err.code = 'misconfigured';
    throw err;
  }
  const memberstack = memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
  const { id } = await memberstack.verifyToken({ token });
  const { data } = await memberstack.members.retrieve({ id });
  if (!data?.id) throw new Error('Member not found');
  return data;
}

/**
 * Require a verified Memberstack token or a valid critique session.
 * Fail closed when the secret is missing.
 */
async function requireVerifiedMember(req) {
  if (!process.env.MEMBERSTACK_SECRET_KEY && !process.env.CRITIQUE_SESSION_SECRET) {
    return { ok: false, status: 500, error: 'Auth not configured' };
  }

  const token = bearerOf(req);
  if (!token) return { ok: false, status: 401, error: 'Not authenticated' };

  const session = readSession(token);
  if (session) {
    return {
      ok: true,
      memberId: session.memberId,
      member: session.member,
      isAdmin: session.isAdmin,
      email: session.email,
      via: 'session'
    };
  }

  // Plain Memberstack JWT / cookie token
  try {
    const memberData = await verifyMemberstackToken(token);
    const isAdmin = isAdminMember(memberData);
    return {
      ok: true,
      memberId: memberData.id,
      member: memberData,
      isAdmin,
      email: (memberData.auth?.email || memberData.email || '').toLowerCase(),
      via: 'memberstack'
    };
  } catch (e) {
    if (e.code === 'misconfigured') return { ok: false, status: 500, error: e.message };
    return { ok: false, status: 401, error: 'Not authenticated' };
  }
}

async function requireVerifiedAdmin(req) {
  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return auth;
  if (!auth.isAdmin) return { ...auth, ok: false, status: 403, error: 'Admin access required' };
  if (auth.via === 'session') {
    const session = readSession(bearerOf(req));
    const ver = await currentAdminSessionVer();
    if (session && session.av !== ver) {
      return { ok: false, status: 401, error: 'Admin session revoked' };
    }
  }
  return auth;
}

function canAccessCritique(auth, critique) {
  if (!auth?.ok || !auth.memberId) return false;
  if (auth.isAdmin) return true;
  return critique?.member_id === auth.memberId;
}

function setCors(req, res) {
  const origin = req.headers.origin || '';
  const host = req.headers.host || '';
  const local = /^localhost:\d+$/i.test(host) || /^127\.0\.0\.1:\d+$/i.test(host);
  const appOrigin = host ? `${(req.headers['x-forwarded-proto'] || 'https')}://${host}` : '';
  let allow = null;
  if (ALLOWED_ORIGINS.has(origin)) allow = origin;
  else if (local && (origin.startsWith('http://127.0.0.1') || origin.startsWith('http://localhost'))) allow = origin;
  else if (!origin && local) allow = appOrigin || 'http://127.0.0.1';
  else if (origin && origin.includes('alanranger-modules.vercel.app')) allow = origin;

  if (allow) {
    res.setHeader('Access-Control-Allow-Origin', allow);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Critique-Session');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  return !!allow || req.method === 'OPTIONS' || !origin;
}

/** Reject disallowed browser origins on credentialed API calls. */
function corsAllowed(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin / server-to-server
  return setCors(req, res);
}

function readBody(req) {
  if (!req.body) return {};
  return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
}

/** @deprecated name kept for call sites during swap — use requireVerifiedMember */
async function resolveMember(req) {
  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return { memberId: null, member: null, isAdmin: false, error: auth.error, status: auth.status };
  return auth;
}

function cors(req, res) {
  return setCors(req, res);
}

module.exports = {
  ALLOWED_ORIGINS,
  SESSION_TTL_SEC,
  ADMIN_SESSION_TTL_SEC,
  ADMIN_SESSION_VER_KEY,
  mintSession,
  readSession,
  currentAdminSessionVer,
  bumpAdminSessionVer,
  requireVerifiedMember,
  requireVerifiedAdmin,
  canAccessCritique,
  setCors,
  corsAllowed,
  cors,
  readBody,
  resolveMember,
  verifyMemberstackToken,
  isAdminMember,
  sessionSecret
};
