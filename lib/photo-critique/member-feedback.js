/** Member per-point critique feedback (agree / not right / circles / usefulness). */

const { buildMarkers } = require('./markers');
const { stripHtml, MAX_NOTE } = require('./feedback-note');
const { circleLetter } = require('./circle-edit');

const MARKS = new Set(['agree', 'not_right']);
const USEFUL = new Set(['very', 'quite', 'not_very']);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const KEY_RE = /^(step4:0|step2:\d+|technique:\d+)$/;

function allowedPointKeys(critique) {
  const { markers } = buildMarkers(critique);
  const keys = new Set();
  for (const m of markers) {
    for (const k of m.keys || []) keys.add(k);
  }
  return keys;
}

function frac(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0 || v > 1) return null;
  return v;
}

function ellipseFromDrag(start, end) {
  const x = (start.x + end.x) / 2;
  const y = (start.y + end.y) / 2;
  const rx = Math.max(0.03, Math.abs(end.x - start.x) / 2);
  const ry = Math.max(0.03, Math.abs(end.y - start.y) / 2);
  return { x, y, rx, ry };
}

function fracPoint(rect, clientX, clientY) {
  const w = rect.width || 1;
  const h = rect.height || 1;
  return {
    x: Math.min(1, Math.max(0, (clientX - rect.left) / w)),
    y: Math.min(1, Math.max(0, (clientY - rect.top) / h))
  };
}

function circLetter(i) {
  return LETTERS[i] || LETTERS[LETTERS.length - 1];
}

function validateCircles(raw) {
  if (raw == null) return { ok: true, circles: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'circles must be an array' };
  if (raw.length > 26) return { ok: false, error: 'too many circles' };
  const circles = [];
  const used = new Set();
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i] || {};
    const x = frac(c.x);
    const y = frac(c.y);
    const rx = frac(c.rx);
    const ry = frac(c.ry);
    if (x == null || y == null || rx == null || ry == null) {
      return { ok: false, error: 'circle coords must be 0–1' };
    }
    const n = circleLetter(c.n, used);
    used.add(n);
    circles.push({
      n,
      x,
      y,
      rx: Math.max(0.01, rx),
      ry: Math.max(0.01, ry),
      label: stripHtml(c.label || '').slice(0, 280)
    });
  }
  return { ok: true, circles };
}

function validatePointMarks(raw, allowed) {
  if (raw == null) return { ok: true, point_marks: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'point_marks must be an array' };
  const point_marks = [];
  const seen = new Set();
  for (const row of raw) {
    if (!row || typeof row !== 'object') return { ok: false, error: 'invalid point mark' };
    const key = String(row.key || '');
    if (!KEY_RE.test(key) || !allowed.has(key)) {
      return { ok: false, error: 'unknown point key' };
    }
    if (!MARKS.has(row.mark)) return { ok: false, error: 'mark must be agree or not_right' };
    if (seen.has(key)) return { ok: false, error: 'duplicate point key' };
    seen.add(key);
    point_marks.push({
      key,
      mark: row.mark,
      comment: stripHtml(row.comment || '').slice(0, MAX_NOTE)
    });
  }
  return { ok: true, point_marks };
}

function validateUsefulness(value) {
  if (value == null || value === '') return { ok: true, usefulness: null };
  if (!USEFUL.has(value)) return { ok: false, error: 'usefulness must be very, quite, or not_very' };
  return { ok: true, usefulness: value };
}

function buildMemberFeedbackPayload(body, critique) {
  const allowed = allowedPointKeys(critique);
  const marks = validatePointMarks(body && body.point_marks, allowed);
  if (!marks.ok) return marks;
  const circ = validateCircles(body && body.circles);
  if (!circ.ok) return circ;
  const use = validateUsefulness(body && body.usefulness);
  if (!use.ok) return use;
  const note = stripHtml((body && body.note) || '');
  if (note.length > MAX_NOTE) return { ok: false, error: `Note must be ${MAX_NOTE} characters or fewer` };
  return {
    ok: true,
    payload: {
      point_marks: marks.point_marks,
      circles: circ.circles,
      usefulness: use.usefulness,
      note: note || null
    }
  };
}

function needsAttention(row) {
  if (!row) return false;
  if (row.usefulness === 'not_very') return true;
  return (row.point_marks || []).some((m) => m && m.mark === 'not_right');
}

function pointFeedbackRank(row) {
  if (!row) return 2;
  return needsAttention(row) ? 0 : 1;
}

function canWriteFeedback(auth, critique) {
  if (!auth?.ok || !auth.memberId || !critique) return false;
  return critique.member_id === auth.memberId;
}

function feedbackPoints(critique) {
  const { markers } = buildMarkers(critique);
  return markers.map((m) => ({
    key: (m.keys && m.keys[0]) || '',
    id: m.id,
    kind: m.kind,
    label: m.label || m.src || 'Point',
    text: m.text || ''
  }));
}

async function lockMemberFeedback(sb, critiqueId) {
  const now = new Date().toISOString();
  await sb.from('critique_member_feedback')
    .update({ locked_at: now, updated_at: now })
    .eq('critique_id', critiqueId)
    .is('locked_at', null);
}

module.exports = {
  MARKS,
  USEFUL,
  allowedPointKeys,
  ellipseFromDrag,
  fracPoint,
  circLetter,
  validateCircles,
  validatePointMarks,
  validateUsefulness,
  buildMemberFeedbackPayload,
  needsAttention,
  pointFeedbackRank,
  canWriteFeedback,
  feedbackPoints,
  lockMemberFeedback
};
