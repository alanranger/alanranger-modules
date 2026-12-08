/** Shared client-side label/colour helpers for the admin critique pages. */

export const GAP_TAGS = ['Edge control', 'Light', 'Clipping', 'Colour', 'Foreground', 'Geometry', 'Diagnosis wrong'];

/** Native `title` tips for the admin review screen (plain English for Alan). */
export const ADMIN_TIPS = {
  match: 'Everything important was right — use when you agree with the diagnosis and the points.',
  matchLocked: 'You disagreed with a point or added circles, so this isn\'t a full match.',
  partial: 'It got the main point, but missed or muddled some details.',
  miss: 'The main diagnosis was wrong.',
  missedNotes: 'Optional notes on anything else it missed — one point per line.',
  doneNext: 'Saves this review and opens the next critique waiting for you.',
  modelDisabled: 'Pick a verdict first.',
  modelSet: 'Feeds this critique, your tags and circle labels into future critiques of the same genre.',
  modelSwitchOff: 'Stops using this critique as a model answer for future critiques.',
  zoom: 'Opens a larger view of the photo so you can check fine detail.',
  circleCanvas: 'Drag on empty photo to draw a circle around something it missed.',
  circleLabel: 'Short label for what this circle marks — shown on future model answers.',
  circleRemove: 'Removes this circle.',
  circleClear: 'Removes every circle you have drawn.',
  findingAgree: 'Agree — this finding looks right.',
  findingWrong: 'Disagree — this finding is wrong or incomplete.',
  markerAgree: 'Agree — this marker\'s finding looks right.',
  markerDisagree: 'Disagree — write what it got wrong, then Save.',
  markerSave: 'Saves your disagreement note for this marker.',
  flagGenuineYes: 'The checker was right to flag this.',
  flagGenuineNo: 'The checker flagged this incorrectly.',
  openMember: 'Opens the same page the member sees, in a new tab.',
  previous: 'Go to the previous critique waiting for review.',
  next: 'Go to the next critique waiting for review.',
  markersToggle: 'Show or hide the numbered markers on the photo.'
};

export const GAP_TAG_TIPS = {
  'Edge control': 'Marks that edges or framing were the gap.',
  Light: 'Marks that light or exposure handling was the gap.',
  Clipping: 'Marks that highlight or shadow clipping was the gap.',
  Colour: 'Marks that colour or white balance was the gap.',
  Foreground: 'Marks that the foreground treatment was the gap.',
  Geometry: 'Marks that lines, lean, or perspective was the gap.',
  'Diagnosis wrong': 'Marks that the main diagnosis itself was wrong.'
};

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

/** Calendar month in Europe/London (matches admin credits / spend tiles). */
export function londonMonthKeyOf(iso) {
  const d = iso ? new Date(iso) : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  return y && m ? `${y}-${m}` : '';
}

/** Short status tag for non-complete rows (batch queued / failed). Null when complete. */
export function statusMeta(status) {
  if (status === 'queued') return { label: 'Queued in batch…', color: '#93c5fd', border: '#1e3a8a' };
  if (status === 'uploading') return { label: 'Not finished — uploading', color: '#fbbf24', border: '#78350f' };
  if (status === 'failed' || status === 'error') return { label: 'Failed', color: '#ef4444', border: '#7f1d1d' };
  if (status === 'complete' || !status) return null;
  return { label: 'Not finished', color: 'var(--ar-text-muted)', border: 'var(--ar-border)' };
}

export function isCritiqueStuck(row) {
  if (!row || !row.created_at) return false;
  if (row.status !== 'uploading' && row.status !== 'queued') return false;
  return Date.now() - Date.parse(row.created_at) > 15 * 60 * 1000;
}

export const RULES_TESTS_FILTER = 'rules_tests';

/** Batch labels present in the list, newest first. */
export function distinctBatches(items) {
  const seen = new Map();
  for (const i of items) {
    if (i.batch_label && !seen.has(i.batch_label)) seen.set(i.batch_label, i.created_at);
  }
  return [...seen.entries()].sort((a, b) => (a[1] < b[1] ? 1 : -1)).map(([label]) => label);
}

export function batchFilterValues(items) {
  const labels = distinctBatches(items);
  const hasRules = (items || []).some((i) => i.source === 'rules_test' || i.is_rules_test);
  return hasRules ? [RULES_TESTS_FILTER, ...labels] : labels;
}

export function batchFilterLabel(value) {
  return value === RULES_TESTS_FILTER ? 'Rules tests' : value;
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
