export const RUN_POLL_MS = 5000;
export const RUN_POLL_MAX_MS = 6 * 60 * 1000;
export const IN_PROGRESS = ['measuring', 'critiquing'];

export async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  let json = {};
  try { json = await res.json(); } catch { json = {}; }
  return { res, json };
}

export function shouldPollRunResponse(status, json, fetchErr) {
  if (fetchErr) return true;
  if (status === 409 && json?.already_running) return true;
  if (status === 502 || status === 503 || status === 504) return true;
  return false;
}

export function rowFromGet(json) {
  return json?.critique || json;
}

export async function pollCritique(id, headers, { intervalMs = RUN_POLL_MS, maxMs = RUN_POLL_MAX_MS } = {}) {
  const start = Date.now();
  let last = null;
  for (;;) {
    const { res, json } = await fetchJson(`/api/photo-critique/${id}`, { headers });
    const row = rowFromGet(json);
    last = row;
    if (res.ok && row) {
      if (row.status === 'complete' || row.status === 'awaiting_intention') return row;
      if (row.status === 'failed') {
        const e = new Error(row.last_error || 'Critique failed');
        e.failed = true;
        e.row = row;
        throw e;
      }
    }
    if (Date.now() - start >= maxMs) {
      const e = new Error('Timed out waiting for the critique');
      e.row = last;
      throw e;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
