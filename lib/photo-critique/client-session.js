/** Browser helpers for critique HMAC sessions (admin + photo critique). */

import siteUrls from '../site-urls.js';
import { handoffDebugEnabled, handoffDebugScanLocation, handoffDebugStep } from './handoff-debug.js';

const SESSION_TOKEN_RE = /critique_session\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

const CRITIQUE_SS = 'ar_critique_session';
const CRITIQUE_LS = 'ar_critique_session_ls';
const CRITIQUE_COOKIE = 'ar_critique_session';
const ADMIN_SS = 'ar_admin_session';
const ADMIN_LS = 'ar_admin_session_ls';
const HANDOFF_FLAG = 'ar_admin_handoff_attempted';
const CRITIQUE_HANDOFF_FLAG = 'ar_critique_handoff_attempted';
const BOUND_MEMBER_KEY = 'ar_critique_bound';
const ADOPT_OK_KEY = 'ar_critique_adopt_ok';
const ADOPT_OK_MS = 15_000;

export const LOGIN_URL = siteUrls.LOGIN_URL;
export const HANDOFF_URL = siteUrls.CRITIQUE_PAGE_URL;
export const ADMIN_APP_ORIGIN = siteUrls.APP_ORIGIN;
export const ADMIN_RENEW_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;
const DRAFT_PREFIX = 'ar_admin_review_draft:';

function keysFor(scope) {
  return scope === 'admin'
    ? { ss: ADMIN_SS, ls: ADMIN_LS }
    : { ss: CRITIQUE_SS, ls: CRITIQUE_LS };
}

export function extractSessionToken(raw) {
  if (!raw) return null;
  const m = String(raw).match(SESSION_TOKEN_RE);
  return m ? m[0] : null;
}

function routerQuerySession(routerQuery) {
  const raw = routerQuery?.session;
  const one = Array.isArray(raw) ? raw[0] : raw;
  if (!one || !String(one).startsWith('critique_session.')) return null;
  return String(one);
}

export function sessionFromLocation(routerQuery) {
  if (typeof window === 'undefined') return null;
  try {
    const fromRouter = routerQuerySession(routerQuery);
    if (fromRouter) return fromRouter;
    const q = new URLSearchParams(window.location.search).get('session');
    if (q && q.startsWith('critique_session.')) return q;
    const rawHash = String(window.location.hash || '').replace(/^#/, '');
    if (rawHash.startsWith('critique_session.')) return rawHash;
    const hp = new URLSearchParams(rawHash);
    let h = hp.get('ar_s') || hp.get('session');
    if (h) {
      try { h = decodeURIComponent(h); } catch (_e) { /* keep h */ }
      if (h.startsWith('critique_session.')) return h;
    }
    return extractSessionToken(window.location.href);
  } catch (_e) { /* ignore */ }
  return null;
}

export function stripSessionFromLocation() {
  try {
    const q = new URLSearchParams(window.location.search);
    q.delete('session');
    const rawHash = String(window.location.hash || '').replace(/^#/, '');
    const dropHash = !rawHash
      ? false
      : rawHash.startsWith('critique_session.')
        || rawHash.startsWith('ar_s=')
        || /(^|&)session=/.test(rawHash);
    const url = `${window.location.pathname}${q.toString() ? `?${q}` : ''}${dropHash ? '' : (window.location.hash || '')}`;
    window.history.replaceState({}, '', url);
  } catch (_e) { /* ignore */ }
}

/** Next `as` path without ?session= so the router cannot restore the token. */
export function routerAsWithoutSession(router) {
  const query = { ...(router?.query || {}) };
  delete query.session;
  const id = query.id;
  const params = new URLSearchParams();
  Object.keys(query).forEach((k) => {
    if (k === 'id') return;
    const v = query[k];
    if (v == null || v === '') return;
    if (Array.isArray(v)) v.forEach((x) => params.append(k, String(x)));
    else params.set(k, String(v));
  });
  let path = String(router?.pathname || '/');
  if (path.includes('[id]')) path = path.replace('[id]', encodeURIComponent(String(id || '')));
  const s = params.toString();
  return { query, as: s ? `${path}?${s}` : path };
}

/** Drop ?session= and #ar_s= from the Next.js URL so the token is not left in history or page text. */
export function dropSessionFromRouter(router) {
  stripSessionFromLocation();
  try {
    if (typeof document !== 'undefined') {
      const el = document.getElementById('__next-route-announcer__');
      if (el) el.textContent = '';
    }
  } catch (_e) { /* ignore */ }
  if (!router?.replace) return;
  try {
    const { query, as } = routerAsWithoutSession(router);
    const done = router.replace({ pathname: router.pathname, query }, as, { shallow: true });
    if (done && typeof done.then === 'function') {
      done.then(() => {
        stripSessionFromLocation();
        try {
          const el = document.getElementById('__next-route-announcer__');
          if (el) el.textContent = '';
        } catch (_err) { /* ignore */ }
      }).catch(() => stripSessionFromLocation());
    }
  } catch (_e) {
    stripSessionFromLocation();
  }
}

function inIframe() {
  try { return typeof window !== 'undefined' && window !== window.top; } catch (_e) { return true; }
}

export function markCritiqueAdoptOk() {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(ADOPT_OK_KEY, String(Date.now())); } catch (_e) { /* ignore */ }
}

export function hasRecentCritiqueAdopt() {
  if (typeof window === 'undefined') return false;
  try {
    const t = Number(window.sessionStorage.getItem(ADOPT_OK_KEY) || 0);
    return t > 0 && (Date.now() - t) < ADOPT_OK_MS;
  } catch (_e) {
    return false;
  }
}

function academyReferrer(host) {
  return /(^|\.)alanranger\.com$/i.test(String(host || ''));
}

function writeCritiqueCookie(token) {
  if (typeof document === 'undefined' || !token) return;
  const exp = decodeSessionPayload(token)?.exp;
  const maxAge = exp ? Math.max(60, exp - Math.floor(Date.now() / 1000)) : 60 * 60 * 24 * 30;
  document.cookie = `${CRITIQUE_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; SameSite=Lax; Secure`;
}

function readCritiqueCookie() {
  if (typeof document === 'undefined') return null;
  const parts = String(document.cookie || '').split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k !== CRITIQUE_COOKIE) continue;
    try { return decodeURIComponent(rest.join('=')); } catch (_e) { return rest.join('='); }
  }
  return null;
}

function clearCritiqueCookie() {
  if (typeof document === 'undefined') return;
  document.cookie = `${CRITIQUE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`;
}

function peekStoredToken(scope) {
  if (typeof window === 'undefined') return null;
  const { ss, ls } = keysFor(scope);
  try {
    const fromSs = window.sessionStorage.getItem(ss);
    if (fromSs && isSessionFresh(fromSs)) return fromSs;
    const fromLs = window.localStorage.getItem(ls);
    if (fromLs && isSessionFresh(fromLs)) return fromLs;
    if (scope === 'critique') {
      const fromCookie = readCritiqueCookie();
      if (fromCookie && isSessionFresh(fromCookie)) return fromCookie;
    }
  } catch (_e) { /* ignore */ }
  return null;
}

export function isAdminReviewContext() {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('review') === '1';
  } catch (_e) {
    return false;
  }
}

/** Decide whether leftover HMAC may be used on the member critique tool. */
export function resolveMemberToolSession({
  querySession, referrerHost, boundMemberId, storedToken, adminReview, adminToken, recentAdopt
}) {
  if (querySession && String(querySession).startsWith('critique_session.')) {
    return { action: 'adopt', token: querySession };
  }
  if (adminReview) {
    const storedAdmin = storedToken && decodeSessionPayload(storedToken)?.admin ? storedToken : null;
    const adminOk = adminToken && decodeSessionPayload(adminToken)?.admin ? adminToken : null;
    const tok = storedAdmin || adminOk;
    if (tok) return { action: 'keep', token: tok };
    return { action: 'stay' };
  }
  const storedId = decodeSessionPayload(storedToken)?.sub;
  const isDemo = String(storedId || '').startsWith('demo_');
  const canKeep = storedToken && storedId && (isDemo || !boundMemberId || String(storedId) === String(boundMemberId));
  if (isDemo && canKeep) return { action: 'keep', token: storedToken };
  if (academyReferrer(referrerHost)) {
    if (recentAdopt && canKeep) return { action: 'keep', token: storedToken };
    return { action: 'handoff' };
  }
  if (canKeep) return { action: 'keep', token: storedToken };
  return { action: 'handoff' };
}

/**
 * Member tool: a launcher ?session= is current Memberstack identity.
 * Leftover localStorage HMAC from another member (or admin) is discarded.
 */
export function bindMemberToolSession(routerQuery) {
  if (typeof window === 'undefined') return null;
  handoffDebugStep('location scan', handoffDebugScanLocation());
  let referrerHost = '';
  try { referrerHost = new URL(document.referrer).hostname; } catch (_e) { /* none */ }
  let boundMemberId = null;
  try { boundMemberId = window.sessionStorage.getItem(BOUND_MEMBER_KEY); } catch (_e) { /* ignore */ }
  const adminReview = isAdminReviewContext();
  const querySession = sessionFromLocation(routerQuery);
  const storedToken = peekStoredToken('critique');
  const recentAdopt = hasRecentCritiqueAdopt();
  handoffDebugStep('session from URL', querySession ? 'found' : 'none');
  const decision = resolveMemberToolSession({
    querySession,
    referrerHost,
    boundMemberId,
    storedToken,
    adminReview,
    adminToken: peekStoredToken('admin'),
    recentAdopt
  });
  handoffDebugStep('bind', {
    action: decision.action,
    hasQuery: !!querySession,
    hasStored: !!storedToken,
    review: adminReview,
    iframe: inIframe(),
    referrerHost: referrerHost || '',
    recentAdopt
  });
  if (decision.action === 'adopt') {
    const payload = decodeSessionPayload(decision.token);
    if (!payload?.admin) clearStoredSession('admin');
    persistSession(decision.token, 'critique');
    try { window.sessionStorage.setItem(BOUND_MEMBER_KEY, payload?.sub || '1'); } catch (_e) { /* ignore */ }
    markCritiqueAdoptOk();
    clearCritiqueHandoffAttempted();
    stripSessionFromLocation();
    handoffDebugStep('adopted', {
      hasSub: !!payload?.sub,
      admin: !!payload?.admin,
      expOk: payload?.exp ? payload.exp > Math.floor(Date.now() / 1000) : false
    });
    return decision.token;
  }
  if (decision.action === 'keep') {
    if (adminReview && decodeSessionPayload(decision.token)?.admin) {
      persistSession(decision.token, 'critique');
    }
    try {
      const sub = decodeSessionPayload(decision.token)?.sub;
      if (sub) window.sessionStorage.setItem(BOUND_MEMBER_KEY, sub);
    } catch (_e) { /* ignore */ }
    return decision.token;
  }
  if (decision.action === 'stay') {
    const retry = querySession || extractSessionToken(window.location.href);
    if (retry) {
      const payload = decodeSessionPayload(retry);
      persistSession(retry, 'critique');
      try { window.sessionStorage.setItem(BOUND_MEMBER_KEY, payload?.sub || '1'); } catch (_e) { /* ignore */ }
      markCritiqueAdoptOk();
      clearCritiqueHandoffAttempted();
      stripSessionFromLocation();
      handoffDebugStep('stay→adopt', { hasSub: !!payload?.sub });
      return retry;
    }
    handoffDebugStep('stay', adminReview ? 'admin review with no admin token' : 'token in URL but unreadable');
    return null;
  }
  handoffDebugStep('handoff', `referrer=${referrerHost || 'none'}, clearing local session`);
  clearStoredSession('critique');
  clearStoredSession('admin');
  try {
    window.sessionStorage.removeItem(BOUND_MEMBER_KEY);
  } catch (_e) { /* ignore */ }
  return null;
}

export function decodeSessionPayload(token) {
  if (!token || !String(token).startsWith('critique_session.')) return null;
  try {
    const raw = String(token).slice('critique_session.'.length).split('.')[0];
    if (!raw) return null;
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '==='.slice((b64.length + 3) % 4);
    return JSON.parse(atob(pad));
  } catch (_e) {
    return null;
  }
}

export function isDemoInviteSession(token) {
  const t = token === undefined
    ? (typeof window !== 'undefined' ? getStoredSession('critique') : null)
    : token;
  return String(decodeSessionPayload(t)?.sub || '').startsWith('demo_');
}

export function isSessionFresh(token) {
  if (!token) return false;
  const data = decodeSessionPayload(token);
  if (!data?.exp) return true;
  return Date.now() < (data.exp * 1000) - 30_000;
}

export const REFRESH_BEFORE_MS = 10 * 60 * 1000;

export function sessionMsLeft(token) {
  const data = decodeSessionPayload(token);
  if (!data?.exp) return Number.POSITIVE_INFINITY;
  return (data.exp * 1000) - Date.now();
}

export function sessionNeedsRefresh(token) {
  return !token || sessionMsLeft(token) < REFRESH_BEFORE_MS;
}

export function buildCritiqueReturnUrl({ resumeId, parentId } = {}) {
  const fallback = `${ADMIN_APP_ORIGIN}/tools/photo-critique`;
  let href = fallback;
  if (typeof window !== 'undefined') href = window.location.href || fallback;
  let u;
  try { u = new URL(href); } catch (_e) { u = new URL(fallback); }
  u.searchParams.delete('session');
  u.searchParams.delete('handoff');
  u.hash = '';
  if (resumeId) u.searchParams.set('resume', String(resumeId));
  if (parentId) u.searchParams.set('parent', String(parentId));
  return u.toString();
}

/** One-shot handoff. Returns true if the browser is navigating away. */
export function reloginForCritique({ resumeId, parentId } = {}) {
  if (typeof window === 'undefined') return false;
  if (sessionFromLocation()) {
    handoffDebugStep('relogin blocked', 'URL still carries a session token — run bindMemberToolSession');
    return false;
  }
  if (hasCritiqueHandoffAttempted()) return false;
  markCritiqueHandoffAttempted();
  beginCritiqueHandoff(buildCritiqueReturnUrl({ resumeId, parentId }));
  return true;
}

/** Re-login when missing, expired, or under 10 minutes left. */
export function reloginIfStale(opts = {}) {
  if (!sessionNeedsRefresh(getStoredSession('critique'))) return false;
  return reloginForCritique(opts);
}

export function isAllowedAdminReturn(url) {
  try {
    const u = new URL(url);
    return u.origin === ADMIN_APP_ORIGIN && u.pathname.startsWith('/academy/admin');
  } catch (_e) {
    return false;
  }
}

/** Member critique upload/result/re-edit URLs on the Academy app. */
export function isAllowedCritiqueReturn(url) {
  try {
    const u = new URL(url);
    return u.origin === ADMIN_APP_ORIGIN && u.pathname.startsWith('/tools/photo-critique');
  } catch (_e) {
    return false;
  }
}

/** Launcher may return to admin or member critique pages only. */
export function isAllowedHandoffReturn(url) {
  return typeof siteUrls.isAllowedAppReturn === 'function'
    ? siteUrls.isAllowedAppReturn(url)
    : (isAllowedAdminReturn(url) || isAllowedCritiqueReturn(url));
}

function stripHandoffParams(url) {
  try {
    const u = new URL(url);
    u.searchParams.delete('session');
    u.searchParams.delete('handoff');
    return u.toString();
  } catch (_e) {
    return url;
  }
}

export function currentAdminReturnUrl() {
  if (typeof window === 'undefined') return `${ADMIN_APP_ORIGIN}/academy/admin`;
  const path = window.location.pathname || '/academy/admin';
  const search = window.location.search || '';
  const target = stripHandoffParams(
    path.startsWith('/academy/admin')
      ? `${ADMIN_APP_ORIGIN}${path}${search}`
      : `${ADMIN_APP_ORIGIN}/academy/admin`
  );
  return isAllowedAdminReturn(target) ? target : `${ADMIN_APP_ORIGIN}/academy/admin`;
}

export function adminDraftKey(id) {
  return `${DRAFT_PREFIX}${id}`;
}

export function readAdminReviewDraft(id) {
  if (typeof window === 'undefined' || !id) return null;
  try {
    const raw = window.sessionStorage.getItem(adminDraftKey(id));
    return raw ? JSON.parse(raw) : null;
  } catch (_e) {
    return null;
  }
}

export function writeAdminReviewDraft(id, snap) {
  if (typeof window === 'undefined' || !id) return;
  try {
    window.sessionStorage.setItem(adminDraftKey(id), JSON.stringify({ ...snap, at: Date.now() }));
  } catch (_e) { /* ignore */ }
}

export function clearAdminReviewDraft(id) {
  if (typeof window === 'undefined' || !id) return;
  try { window.sessionStorage.removeItem(adminDraftKey(id)); } catch (_e) { /* ignore */ }
}

let adminRenewInFlight = null;

export function adminSessionNeedsRenew(token) {
  if (!token) return false;
  const data = decodeSessionPayload(token);
  if (!data?.admin) return false;
  return sessionMsLeft(token) < ADMIN_RENEW_BEFORE_MS;
}

export async function maybeRenewAdminSession() {
  const tok = getAdminSession();
  if (!adminSessionNeedsRenew(tok)) return tok;
  if (adminRenewInFlight) return adminRenewInFlight;
  adminRenewInFlight = (async () => {
    const res = await fetch('/api/admin/session-renew', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }
    });
    if (!res.ok) return tok;
    const data = await res.json().catch(() => ({}));
    if (data.token) persistAdminSession(data.token);
    return data.token || tok;
  })().finally(() => { adminRenewInFlight = null; });
  return adminRenewInFlight;
}

export function persistSession(token, scope = 'critique') {
  if (!token || typeof window === 'undefined') return;
  const { ss, ls } = keysFor(scope);
  let ssOk = false;
  let lsOk = false;
  try { window.sessionStorage.setItem(ss, token); ssOk = true; } catch (_e) { /* ignore */ }
  try { window.localStorage.setItem(ls, token); lsOk = true; } catch (_e) { /* ignore */ }
  if (scope === 'critique') writeCritiqueCookie(token);
  if (handoffDebugEnabled()) {
    handoffDebugStep('persist', `scope=${scope}, sessionStorage=${ssOk}, localStorage=${lsOk}`);
  }
}

export function clearStoredSession(scope = 'critique') {
  if (typeof window === 'undefined') return;
  const { ss, ls } = keysFor(scope);
  try { window.sessionStorage.removeItem(ss); } catch (_e) { /* ignore */ }
  try { window.localStorage.removeItem(ls); } catch (_e) { /* ignore */ }
  if (scope === 'critique') clearCritiqueCookie();
}

/**
 * Read session for scope. Query ?session= always wins and overwrites that scope's store.
 */
export function getStoredSession(scope = 'critique') {
  if (typeof window === 'undefined') return null;
  try {
    const { ss, ls } = keysFor(scope);
    const fromQuery = sessionFromLocation();
    if (fromQuery && fromQuery.startsWith('critique_session.')) {
      if (scope === 'admin' && !decodeSessionPayload(fromQuery)?.admin) {
        /* member launcher token is not an admin session */
      } else {
        persistSession(fromQuery, scope);
        if (scope !== 'admin') stripSessionFromLocation();
        return fromQuery;
      }
    }
    const fromSession = window.sessionStorage.getItem(ss);
    if (fromSession && isSessionFresh(fromSession)) return fromSession;
    const fromLs = window.localStorage.getItem(ls);
    if (fromLs && isSessionFresh(fromLs)) {
      try { window.sessionStorage.setItem(ss, fromLs); } catch (_e) { /* ignore */ }
      return fromLs;
    }
    if (scope === 'critique') {
      const fromCookie = readCritiqueCookie();
      if (fromCookie && isSessionFresh(fromCookie)) {
        persistSession(fromCookie, 'critique');
        return fromCookie;
      }
    }
    if (fromSession || fromLs) clearStoredSession(scope);
    return null;
  } catch (_e) {
    return null;
  }
}

export function getAdminSession() {
  return getStoredSession('admin');
}

export function persistAdminSession(token) {
  persistSession(token, 'admin');
}

export function clearAdminSession() {
  clearStoredSession('admin');
}

export function hasAdminHandoffAttempted() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.sessionStorage.getItem(HANDOFF_FLAG) === '1') return true;
    return new URLSearchParams(window.location.search).get('handoff') === '1';
  } catch (_e) {
    return false;
  }
}

export function markAdminHandoffAttempted() {
  try { window.sessionStorage.setItem(HANDOFF_FLAG, '1'); } catch (_e) { /* ignore */ }
}

export function clearAdminHandoffAttempted() {
  try { window.sessionStorage.removeItem(HANDOFF_FLAG); } catch (_e) { /* ignore */ }
  try {
    const q = new URLSearchParams(window.location.search);
    if (!q.has('handoff')) return;
    q.delete('handoff');
    const url = `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash || ''}`;
    window.history.replaceState({}, '', url);
  } catch (_e) { /* ignore */ }
}

export function hasCritiqueHandoffAttempted() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.sessionStorage.getItem(CRITIQUE_HANDOFF_FLAG) === '1') return true;
    return new URLSearchParams(window.location.search).get('handoff') === '1';
  } catch (_e) {
    return false;
  }
}

export function markCritiqueHandoffAttempted() {
  try { window.sessionStorage.setItem(CRITIQUE_HANDOFF_FLAG, '1'); } catch (_e) { /* ignore */ }
}

export function clearCritiqueHandoffAttempted() {
  try { window.sessionStorage.removeItem(CRITIQUE_HANDOFF_FLAG); } catch (_e) { /* ignore */ }
  try {
    const q = new URLSearchParams(window.location.search);
    if (!q.has('handoff')) return;
    q.delete('handoff');
    const url = `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash || ''}`;
    window.history.replaceState({}, '', url);
  } catch (_e) { /* ignore */ }
}

/** Redirect to launcher with validated member-critique return= (keeps ?parent= etc.). */
export function beginCritiqueHandoff(returnUrl) {
  if (typeof window === 'undefined') return;
  let target = returnUrl || window.location.href;
  if (!isAllowedCritiqueReturn(target)) {
    const path = window.location.pathname || '';
    const search = window.location.search || '';
    target = path.startsWith('/tools/photo-critique')
      ? `${ADMIN_APP_ORIGIN}${path}${search}`
      : `${ADMIN_APP_ORIGIN}/tools/photo-critique`;
  }
  if (!isAllowedCritiqueReturn(target)) {
    target = `${ADMIN_APP_ORIGIN}/tools/photo-critique`;
  }
  try {
    const u = new URL(target);
    u.searchParams.delete('session');
    u.searchParams.delete('handoff');
    u.hash = '';
    target = u.toString();
  } catch (_e) { /* keep target */ }
  window.location.assign(`${HANDOFF_URL}?return=${encodeURIComponent(target)}`);
}

export function critiqueHandoffHref(returnUrl) {
  let target = returnUrl || (typeof window !== 'undefined' ? window.location.href : `${ADMIN_APP_ORIGIN}/tools/photo-critique`);
  if (!isAllowedCritiqueReturn(target)) target = `${ADMIN_APP_ORIGIN}/tools/photo-critique`;
  try {
    const u = new URL(target);
    u.searchParams.delete('session');
    u.searchParams.set('handoff', '1');
    u.hash = '';
    target = u.toString();
  } catch (_e) { /* keep target */ }
  return `${HANDOFF_URL}?return=${encodeURIComponent(target)}`;
}

/** Redirect to www.alanranger.com launcher with validated return=. */
export function beginAdminHandoff(returnUrl) {
  if (typeof window === 'undefined') return;
  let target = stripHandoffParams(returnUrl || currentAdminReturnUrl());
  if (!isAllowedAdminReturn(target)) {
    target = currentAdminReturnUrl();
  }
  if (!isAllowedAdminReturn(target)) {
    target = `${ADMIN_APP_ORIGIN}/academy/admin`;
  }
  try {
    const u = new URL(target);
    if (hasAdminHandoffAttempted()) u.searchParams.set('handoff', '1');
    target = u.toString();
  } catch (_e) { /* keep target */ }
  window.location.assign(`${HANDOFF_URL}?return=${encodeURIComponent(target)}`);
}

/** Clear admin session and send Alan to login, then back via hand-off. */
export function beginAdminAccountSwitch() {
  const safe = currentAdminReturnUrl();
  clearAdminSession();
  clearAdminHandoffAttempted();
  const handoff = `${HANDOFF_URL}?return=${encodeURIComponent(safe)}`;
  window.location.assign(`${LOGIN_URL}?redirect=${encodeURIComponent(handoff)}`);
}

export async function authHeaders(scope = 'critique') {
  const headers = { 'Content-Type': 'application/json' };
  const session = getStoredSession(scope);
  if (session) {
    headers.Authorization = `Bearer ${session}`;
    return headers;
  }
  try {
    const ms = window.$memberstackDom;
    if (ms?.getMemberCookie) {
      const token = await Promise.race([
        Promise.resolve(ms.getMemberCookie()).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 2500))
      ]);
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch (_e) { /* no Memberstack on this origin */ }
  return headers;
}

export async function ensureSession(scope = 'critique') {
  const existing = getStoredSession(scope);
  if (existing) return existing;
  const headers = await authHeaders(scope);
  if (!headers.Authorization) return null;
  if (String(headers.Authorization).includes('critique_session.')) {
    return headers.Authorization.replace(/^Bearer\s+/i, '');
  }
  const res = await fetch('/api/photo-critique/create-session', {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.token) {
    persistSession(data.token, scope);
    return data.token;
  }
  return null;
}

/**
 * On 403: clear admin session and re-hand-off once; only emit forbidden after that.
 */
export async function adminFetch(url, opts = {}) {
  const session = await ensureSession('admin');
  if (!session) {
    beginAdminHandoff();
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const headers = { ...(opts.headers || {}), ...(await authHeaders('admin')) };
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401) {
    clearAdminSession();
    beginAdminHandoff();
  } else if (res.status === 403) {
    if (!hasAdminHandoffAttempted()) {
      clearAdminSession();
      markAdminHandoffAttempted();
      beginAdminHandoff();
    } else {
      try {
        window.dispatchEvent(new CustomEvent('ar-admin-forbidden', {
          detail: { url, status: 403 },
        }));
      } catch (_e) { /* ignore */ }
    }
  } else if (res.ok) {
    clearAdminHandoffAttempted();
    maybeRenewAdminSession().catch(() => {});
  }
  return res;
}

export function asArray(data) {
  return Array.isArray(data) ? data : [];
}
