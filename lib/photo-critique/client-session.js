/** Browser helpers for the critique HMAC session. */

const KEY = 'ar_critique_session';
export const LOGIN_URL = 'https://www.alanranger.com/academy/login';

function stripSessionQuery() {
  try {
    const q = new URLSearchParams(window.location.search);
    if (!q.has('session')) return;
    q.delete('session');
    const url = `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash || ''}`;
    window.history.replaceState({}, '', url);
  } catch (_e) { /* ignore */ }
}

export function getStoredSession() {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search);
    const fromQuery = q.get('session');
    if (fromQuery && fromQuery.startsWith('critique_session.')) {
      window.sessionStorage.setItem(KEY, fromQuery);
      stripSessionQuery();
      return fromQuery;
    }
    return window.sessionStorage.getItem(KEY);
  } catch (_e) {
    return null;
  }
}

export function clearStoredSession() {
  try { window.sessionStorage.removeItem(KEY); } catch (_e) { /* ignore */ }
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
  // If we already have a Memberstack token on this origin, exchange it.
  const res = await fetch('/api/photo-critique/create-session', { method: 'POST', headers });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.token) {
    window.sessionStorage.setItem(KEY, data.token);
    return data.token;
  }
  return null;
}
