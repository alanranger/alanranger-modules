/** Browser helpers for the critique HMAC session (admin + photo critique). */

const KEY = 'ar_critique_session';
const LS_KEY = 'ar_critique_session_ls';
export const LOGIN_URL = 'https://www.alanranger.com/academy/login';
export const HANDOFF_URL = 'https://www.alanranger.com/photo-critique-test';
export const ADMIN_APP_ORIGIN = 'https://alanranger-modules.vercel.app';

function stripSessionQuery() {
  try {
    const q = new URLSearchParams(window.location.search);
    if (!q.has('session')) return;
    q.delete('session');
    const url = `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash || ''}`;
    window.history.replaceState({}, '', url);
  } catch (_e) { /* ignore */ }
}

function decodeSessionPayload(token) {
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

export function isSessionFresh(token) {
  if (!token) return false;
  const data = decodeSessionPayload(token);
  if (!data?.exp) return true;
  return Date.now() < (data.exp * 1000) - 30_000;
}

export function isAllowedAdminReturn(url) {
  try {
    const u = new URL(url);
    return u.origin === ADMIN_APP_ORIGIN && u.pathname.startsWith('/academy/admin');
  } catch (_e) {
    return false;
  }
}

export function persistSession(token) {
  if (!token || typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(KEY, token); } catch (_e) { /* ignore */ }
  try { window.localStorage.setItem(LS_KEY, token); } catch (_e) { /* ignore */ }
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(KEY); } catch (_e) { /* ignore */ }
  try { window.localStorage.removeItem(LS_KEY); } catch (_e) { /* ignore */ }
}

export function getStoredSession() {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search);
    const fromQuery = q.get('session');
    if (fromQuery && fromQuery.startsWith('critique_session.')) {
      persistSession(fromQuery);
      stripSessionQuery();
      return fromQuery;
    }
    const fromSession = window.sessionStorage.getItem(KEY);
    if (fromSession && isSessionFresh(fromSession)) return fromSession;
    const fromLs = window.localStorage.getItem(LS_KEY);
    if (fromLs && isSessionFresh(fromLs)) {
      try { window.sessionStorage.setItem(KEY, fromLs); } catch (_e) { /* ignore */ }
      return fromLs;
    }
    if (fromSession || fromLs) clearStoredSession();
    return null;
  } catch (_e) {
    return null;
  }
}

/** Redirect to www.alanranger.com launcher with validated return=. */
export function beginAdminHandoff(returnUrl) {
  if (typeof window === 'undefined') return;
  let target = returnUrl || window.location.href;
  if (!isAllowedAdminReturn(target)) {
    const path = window.location.pathname || '';
    const search = window.location.search || '';
    target = path.startsWith('/academy/admin')
      ? `${ADMIN_APP_ORIGIN}${path}${search}`
      : `${ADMIN_APP_ORIGIN}/academy/admin`;
  }
  if (!isAllowedAdminReturn(target)) {
    target = `${ADMIN_APP_ORIGIN}/academy/admin`;
  }
  window.location.assign(`${HANDOFF_URL}?return=${encodeURIComponent(target)}`);
}

export async function authHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const session = getStoredSession();
  if (session) {
    headers.Authorization = `Bearer ${session}`;
    return headers;
  }
  try {
    const ms = window.$memberstackDom;
    if (ms?.getMemberCookie) {
      const token = await ms.getMemberCookie();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch (_e) { /* no Memberstack on this origin */ }
  return headers;
}

export async function ensureSession() {
  const existing = getStoredSession();
  if (existing) return existing;
  const headers = await authHeaders();
  if (!headers.Authorization) return null;
  if (String(headers.Authorization).includes('critique_session.')) {
    return headers.Authorization.replace(/^Bearer\s+/i, '');
  }
  const res = await fetch('/api/photo-critique/create-session', { method: 'POST', headers });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.token) {
    persistSession(data.token);
    return data.token;
  }
  return null;
}

/**
 * Admin API fetch: attaches session, 401 → hand-off, 403 → Not an admin event.
 */
export async function adminFetch(url, opts = {}) {
  const session = await ensureSession();
  if (!session) {
    beginAdminHandoff();
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const headers = { ...(opts.headers || {}), ...(await authHeaders()) };
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401) {
    clearStoredSession();
    beginAdminHandoff();
  } else if (res.status === 403) {
    try {
      window.dispatchEvent(new CustomEvent('ar-admin-forbidden', {
        detail: { url, status: 403 },
      }));
    } catch (_e) { /* ignore */ }
  }
  return res;
}

/** Safe array for API payloads that may be error objects. */
export function asArray(data) {
  return Array.isArray(data) ? data : [];
}
