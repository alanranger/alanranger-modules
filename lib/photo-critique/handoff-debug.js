/** On-page hand-off traces (?debug=1). Never stores or prints the HMAC token. */

const TOKEN_RE = /critique_session\.[A-Za-z0-9._~-]+/gi;

let steps = [];

export function redactHandoffText(value) {
  return String(value || '').replace(TOKEN_RE, 'critique_session.[redacted]');
}

export function isHandoffDebug() {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('debug') === '1';
  } catch (_e) {
    return false;
  }
}

export const handoffDebugEnabled = isHandoffDebug;

export function getHandoffDebugSteps() {
  return steps.slice();
}

export function handoffTrace(step, detail) {
  if (typeof window === 'undefined') return;
  if (!isHandoffDebug()) return;
  const rec = {
    t: Date.now(),
    step: String(step || ''),
    detail: typeof detail === 'string' ? redactHandoffText(detail) : redactHandoffText(JSON.stringify(detail || {}))
  };
  steps = steps.concat(rec).slice(-40);
  try { window.__arHandoffDebug = steps; } catch (_e) { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent('ar-handoff-debug')); } catch (_e) { /* ignore */ }
}

export function handoffDebugStep(label, detail) {
  handoffTrace(label, detail || '');
}

export function handoffDebugScanLocation() {
  if (typeof window === 'undefined') return {};
  try {
    const q = new URLSearchParams(window.location.search);
    const hashRaw = String(window.location.hash || '').replace(/^#/, '');
    return {
      hasQuerySession: !!q.get('session'),
      hasHashArS: /(^|&)ar_s=/.test(hashRaw),
      hasBareHashToken: hashRaw.startsWith('critique_session.'),
      hrefHasTokenPattern: TOKEN_RE.test(window.location.href),
      handoffQuery: q.get('handoff') === '1',
      iframe: (() => { try { return window !== window.top; } catch (_e) { return true; } })(),
      referrerHost: (() => {
        try { return new URL(document.referrer).hostname; } catch (_e) { return ''; }
      })()
    };
  } catch (_e) {
    return { parseError: true };
  }
}