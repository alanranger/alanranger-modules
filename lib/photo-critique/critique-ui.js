/** Shared client-side label/colour helpers for the admin critique pages. */

export const GAP_TAGS = ['Edge control', 'Light', 'Clipping', 'Colour', 'Foreground', 'Geometry', 'Diagnosis wrong'];

export function gbp(pence) {
  if (pence == null || !Number.isFinite(Number(pence))) return '—';
  return `£${(Number(pence) / 100).toFixed(2)}`;
}

export function ukDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

export function ukTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function ukDateTime(iso) {
  if (!iso) return '—';
  return `${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${ukTime(iso)}`;
}

/** Route + intention source → short tag, e.g. "A · own words" or "B · option 3". */
export function intentionTag(route, source) {
  const m = String(source || '').match(/^suggested_([123])$/);
  if (m) return `B · option ${m[1]}`;
  if (route === 'B') return 'B · suggested';
  return 'A · own words';
}

export function feedbackMeta(value) {
  if (value === 'yes') return { label: 'Yes', color: '#22c55e', border: '#14532d' };
  if (value === 'partly') return { label: 'Partly', color: '#f59e0b', border: '#78350f' };
  if (value === 'not_really') return { label: 'Not really', color: '#ef4444', border: '#7f1d1d' };
  if (value === 'no') return { label: 'No', color: '#ef4444', border: '#7f1d1d' };
  return { label: 'No answer', color: 'var(--ar-text-muted)', border: 'var(--ar-border)' };
}

export function verdictMeta(verdict, reviewed, inProgress = false) {
  if (inProgress) return { label: 'In progress', color: '#facc15', border: '#854d0e' };
  if (!reviewed) return { label: 'Not reviewed', color: 'var(--ar-text-muted)', border: 'var(--ar-border)' };
  if (verdict === 'match') return { label: 'Match', color: '#22c55e', border: '#14532d' };
  if (verdict === 'partial') return { label: 'Partial', color: '#f59e0b', border: '#78350f' };
  if (verdict === 'miss') return { label: 'Miss', color: '#ef4444', border: '#7f1d1d' };
  return { label: verdict || '—', color: 'var(--ar-text-muted)', border: 'var(--ar-border)' };
}

export function monthKeyOf(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Short status tag for non-complete rows (batch queued / failed). Null when complete. */
export function statusMeta(status) {
  if (status === 'queued') return { label: 'Queued in batch…', color: '#93c5fd', border: '#1e3a8a' };
  if (status === 'failed') return { label: 'Failed', color: '#ef4444', border: '#7f1d1d' };
  if (status === 'complete' || !status) return null;
  return { label: status, color: 'var(--ar-text-muted)', border: 'var(--ar-border)' };
}

/** Batch labels present in the list, newest first. */
export function distinctBatches(items) {
  const seen = new Map();
  for (const i of items) {
    if (i.batch_label && !seen.has(i.batch_label)) seen.set(i.batch_label, i.created_at);
  }
  return [...seen.entries()].sort((a, b) => (a[1] < b[1] ? 1 : -1)).map(([label]) => label);
}

/** Done/queued/failed, £ cost + average, and Match/Partial/Miss counts + % for one batch label. */
export function batchSummary(items, label) {
  const rows = items.filter((i) => i.batch_label === label);
  if (!rows.length) return null;
  const by = (fn) => rows.filter(fn).length;
  const cost = rows.reduce((s, i) => s + (Number(i.cost_pence) || 0), 0);
  const reviewed = rows.filter((i) => i.reviewed);
  const rv = reviewed.length;
  const vb = (v) => reviewed.filter((i) => i.verdict === v).length;
  const pct = (n) => (rv ? Math.round((n / rv) * 100) : 0);
  return {
    label,
    batch_id: (rows.find((r) => r.batch_id) || {}).batch_id || null,
    total: rows.length,
    done: by((i) => i.status === 'complete'),
    queued: by((i) => i.status === 'queued'),
    failed: by((i) => i.status === 'failed'),
    cost_pence: cost,
    avg_pence: rows.length ? cost / rows.length : 0,
    reviewed: rv,
    match: vb('match'), partial: vb('partial'), miss: vb('miss'),
    match_pct: pct(vb('match')), partial_pct: pct(vb('partial')), miss_pct: pct(vb('miss'))
  };
}
