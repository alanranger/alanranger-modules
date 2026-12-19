/** Scored main-issue families for rules-test / admin batch A1 only (Q1425). */
const ORDER = ['S1', 'S2', 'S3', 'S4', 'F1', 'F2', 'T1', 'T2', 'T3'];

const LABELS = {
  S1: 'Something competes with the subject for brightness or contrast.',
  S2: 'A distraction at an edge or corner (clone-out object; bright or dark patch pulling the eye out; unbalanced corners or sides in symmetrical or pattern pictures).',
  S3: 'A soft, out-of-focus, grey or bright element between the camera and the subject that crosses or hides the route to the subject.',
  S4: 'Composition, framing or crop (a cut-off edge, cramped or loose framing, a tangent).',
  F1: 'The moment, expression or gesture does not support the intention.',
  F2: 'Light quality or mood does not support the intention.',
  T1: 'Sharpness or focus where it matters.',
  T2: 'Exposure or tonal problems on the subject (clipping only when measured; grey, flat or muddy skin midtones in portraits).',
  T3: 'Colour cast or saturation.'
};

const MAIN_ISSUE_CANDIDATES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scores', 'reasons'],
  properties: {
    scores: { type: 'array', items: { type: 'number' } },
    reasons: { type: 'array', items: { type: 'string' } }
  }
};

const CHECKLIST_PROMPT = [
  'MAIN ISSUE CANDIDATES (rules test): fill main_issue_candidates.scores and .reasons as arrays of 9 in this order: S1,S2,S3,S4,F1,F2,T1,T2,T3. Score 0–3 against the stated intention (0 not present, 1 minor/refinement, 2 noticeable, 3 materially limits the intention). Each reason is one line naming where in the frame.',
  ORDER.map((k) => `${k}. ${LABELS[k]}`).join(' '),
  'The main issue is the first code in that order with score 3. If none score 3, step4.no_main_issue true and headline exactly "No main issue: refinements only". step4.headline must describe that selected code.'
].join(' ');

function clipScore(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(3, Math.round(v)));
}

function rowAt(raw, i, k) {
  if (raw && Array.isArray(raw.scores)) {
    return { score: raw.scores[i], reason: Array.isArray(raw.reasons) ? raw.reasons[i] : '' };
  }
  return (raw && raw[k]) || {};
}

function normalizeCandidates(raw) {
  const out = {};
  for (let i = 0; i < ORDER.length; i += 1) {
    const k = ORDER[i];
    const row = rowAt(raw, i, k);
    out[k] = {
      score: clipScore(row.score),
      reason: String(row.reason || '').trim().slice(0, 240)
    };
  }
  return out;
}

function pickWinner(cands) {
  const n = normalizeCandidates(cands);
  const three = ORDER.find((k) => n[k].score === 3);
  if (three) return { code: three, noMain: false, scores: n };
  return { code: null, noMain: true, scores: n, refinements: ORDER.filter((k) => n[k].score === 2) };
}

function clipHeadline(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).slice(0, 25).join(' ');
}

function isNoMainHeadline(h) {
  return /^no main issue/i.test(String(h || '').trim());
}

function applyChecklistSelection(data) {
  if (!data || !data.main_issue_candidates) return { data, applied: false };
  const pick = pickWinner(data.main_issue_candidates);
  const scores = { ...pick.scores, selected: pick.code };
  const step4 = { ...(data.step4 || {}) };
  let enforced = false;
  if (pick.noMain) {
    if (!step4.no_main_issue || !isNoMainHeadline(step4.headline)) enforced = true;
    step4.no_main_issue = true;
    step4.headline = 'No main issue: refinements only';
  } else {
    if (step4.no_main_issue || isNoMainHeadline(step4.headline)) {
      step4.headline = clipHeadline(pick.scores[pick.code].reason) || LABELS[pick.code];
      enforced = true;
    }
    step4.no_main_issue = false;
  }
  return {
    data: { ...data, step4, main_issue_candidates: scores },
    applied: true,
    selected: pick.code,
    enforced
  };
}

module.exports = {
  ORDER,
  LABELS,
  MAIN_ISSUE_CANDIDATES_SCHEMA,
  CHECKLIST_PROMPT,
  normalizeCandidates,
  pickWinner,
  applyChecklistSelection
};
