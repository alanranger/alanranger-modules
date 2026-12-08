import { useCallback, useEffect, useState } from 'react';
import {
  adminFetch,
  authHeaders,
  decodeSessionPayload,
  getStoredSession
} from '../../lib/photo-critique/client-session';

const FONT = 'Arial, Helvetica, sans-serif';
const OUTLINE = {
  background: 'transparent',
  color: 'var(--ar-text, #f9fafb)',
  border: '1px solid var(--ar-border, #374151)',
  borderRadius: 8,
  padding: '8px 14px',
  fontWeight: 600,
  fontSize: 14,
  cursor: 'pointer',
  fontFamily: FONT
};

async function shareHeaders(useAdminFetch) {
  if (useAdminFetch) return null;
  let headers = await authHeaders('admin');
  if (headers.Authorization) return headers;
  headers = await authHeaders('critique');
  return headers;
}

async function shareRequest(critiqueId, method, { useAdminFetch }) {
  const url = `/api/photo-critique/${encodeURIComponent(critiqueId)}/share`;
  if (useAdminFetch) {
    return adminFetch(url, { method });
  }
  const headers = await shareHeaders(false);
  return fetch(url, { method, headers });
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

export default function ShareLinkControl({ critiqueId, useAdminFetch = false, buttonStyle = OUTLINE }) {
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    if (!critiqueId) return;
    try {
      const res = await shareRequest(critiqueId, 'GET', { useAdminFetch });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load share state');
      setUrl(json.active ? json.url : null);
    } catch (e) {
      setErr(e.message || String(e));
    }
  }, [critiqueId, useAdminFetch]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  async function onShare() {
    if (!critiqueId || busy) return;
    setBusy(true);
    setErr('');
    try {
      const res = await shareRequest(critiqueId, 'POST', { useAdminFetch });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not create link');
      const next = json.url;
      setUrl(next);
      try { await copyText(next); } catch (_e) { /* clipboard blocked; URL still shown */ }
      setCopied(true);
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onStop() {
    if (!critiqueId || busy) return;
    setBusy(true);
    setErr('');
    try {
      const res = await shareRequest(critiqueId, 'DELETE', { useAdminFetch });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not revoke');
      setUrl(null);
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontFamily: FONT }}>
      {url ? (
        <>
          <span style={{ fontSize: 12, color: '#9ca3af', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={url}>
            {url}
          </span>
          <button type="button" style={buttonStyle} disabled={busy} onClick={onStop}>Stop sharing</button>
        </>
      ) : (
        <button type="button" style={buttonStyle} disabled={busy} onClick={onShare}>Share link</button>
      )}
      {copied ? <span style={{ fontSize: 12, color: '#9ca3af' }}>Link copied</span> : null}
      {err ? <span style={{ fontSize: 12, color: '#f87171' }}>{err}</span> : null}
    </div>
  );
}

export function useAdminViewer(enabled = true) {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const t = getStoredSession('admin') || getStoredSession('critique');
    setAdmin(!!decodeSessionPayload(t)?.admin);
  }, [enabled]);
  return admin;
}