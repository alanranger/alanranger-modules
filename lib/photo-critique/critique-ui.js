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

export function verdictMeta(verdict, reviewed) {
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
