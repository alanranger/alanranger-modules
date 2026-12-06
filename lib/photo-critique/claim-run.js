/** Atomic claim so a critique cannot start two AI runs at once. */

const STALE_MS = 10 * 60 * 1000;
const IN_PROGRESS = ['measuring', 'critiquing'];
const DEFAULT_FROM = ['uploading', 'uploaded', 'failed'];

function staleCutoffIso(now = Date.now()) {
  return new Date(now - STALE_MS).toISOString();
}

function isStaleTimestamp(iso, now = Date.now()) {
  if (!iso) return false;
  return Date.parse(iso) < now - STALE_MS;
}

function claimPatch(patch, nowIso) {
  return { ...patch, run_started_at: nowIso, last_error: null };
}

async function updateIfStatusIn(sb, id, patch, statuses, beforeIso) {
  let q = sb.from('critiques').update(patch).eq('id', id).in('status', statuses);
  if (beforeIso) q = q.lt('run_started_at', beforeIso);
  return q.select('*').maybeSingle();
}

/**
 * One conditional update. Second caller gets no row.
 * Stale measuring/critiquing (run_started_at older than 10 min) can be reclaimed.
 */
async function claimCritiqueRun(sb, id, patch, { fromStatuses = DEFAULT_FROM, now = Date.now() } = {}) {
  const nowIso = new Date(now).toISOString();
  const body = claimPatch(patch, nowIso);
  const first = await updateIfStatusIn(sb, id, body, fromStatuses);
  if (first.error) throw new Error(first.error.message);
  if (first.data) return { ok: true, stale: false, row: first.data };

  const cur = await sb.from('critiques').select('id, status, run_started_at').eq('id', id).maybeSingle();
  if (cur.error) throw new Error(cur.error.message);
  if (!cur.data) return { ok: false, missing: true };

  if (IN_PROGRESS.includes(cur.data.status) && isStaleTimestamp(cur.data.run_started_at, now)) {
    const reclaim = await updateIfStatusIn(sb, id, body, IN_PROGRESS, staleCutoffIso(now));
    if (reclaim.error) throw new Error(reclaim.error.message);
    if (reclaim.data) {
      console.log(JSON.stringify({ event: 'stale_run_reclaimed', id }));
      return { ok: true, stale: true, row: reclaim.data };
    }
  }

  return {
    ok: false,
    already_running: IN_PROGRESS.includes(cur.data.status),
    status: cur.data.status,
    row: cur.data
  };
}

function conflictBody(claim) {
  return { status: claim.status || null, already_running: !!claim.already_running };
}

module.exports = {
  STALE_MS,
  IN_PROGRESS,
  DEFAULT_FROM,
  isStaleTimestamp,
  staleCutoffIso,
  claimCritiqueRun,
  conflictBody
};
