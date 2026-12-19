/** Scored main-issue families for live and rules-test A1 (Q1425 / Q1555). */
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

/** Alan-approved score-3 anchors. Fallback if the table is empty. */
const CALIBRATION = [
  {
    orig: 'c867c3d3-69f0-4056-9e97-fa759f9e7f03',
    sha1: '0a2c695120a6ca4d73285762217053ee1dcfb52c',
    code: 'S1',
    reason: 'White shirt brighter than the face pulls the eye down and out'
  },
  {
    orig: '405894d4-f325-456d-a4cd-cc2e7c0b8d0f',
    sha1: '84d5957ebd72d186540d9466dcd2ab468c039e3c',
    code: 'S1',
    reason: 'Stone stripes behind the heads compete with the faces'
  },
  {
    orig: '160d50b2-cf2c-43d6-9d0c-e55376ef1e74',
    sha1: '42ebbd9ede102d3304d152c46f4e610a229aef6b',
    code: 'S2',
    reason: 'Bright left side pulls the eye out; the dark top-left corner does not match the other three — balance matters in symmetry'
  },
  {
    orig: '4e0e559c-593f-43d4-b1bf-b30551876475',
    sha1: '1144d9212f0d78b476f1a48427fe1e6761f9ba40',
    code: 'S3',
    reason: 'Out-of-focus grey filament in the foreground obscures the route to the centre'
  }
];

function lineOf(e) {
  return `${e.code}=${e.score || 3}: ${e.reason}`;
}

function calibrationLines(excludeOrig) {
  const skip = String(excludeOrig || '');
  return CALIBRATION.filter((e) => e.orig !== skip).map(lineOf);
}

function calibrationLinesBySha1(excludeSha1) {
  const skip = String(excludeSha1 || '');
  return CALIBRATION.filter((e) => e.sha1 !== skip).map(lineOf);
}

function linesFromRows(rows, excludeSha1) {
  const skip = String(excludeSha1 || '');
  return (rows || [])
    .filter((r) => String(r.working_jpeg_sha1 || '') !== skip)
    .map((r) => `${r.checklist_code}=${r.score || 3}: ${r.main_issue}`);
}

async function loadCalibrationLines(sb, excludeSha1) {
  if (!sb || typeof sb.from !== 'function') return calibrationLinesBySha1(excludeSha1);
  const { data, error } = await sb
    .from('critique_calibration_examples')
    .select('working_jpeg_sha1, checklist_code, score, main_issue')
    .eq('active', true)
    .order('added_at', { ascending: true });
  if (error) throw new Error(error.message);
  if (!(data || []).length) return calibrationLinesBySha1(excludeSha1);
  return linesFromRows(data, excludeSha1);
}

function checklistPrompt(arg) {
  const cal = Array.isArray(arg && arg.lines)
    ? arg.lines
    : calibrationLines(typeof arg === 'string' ? arg : (arg && arg.excludeOrig));
  return [
    'MAIN ISSUE CANDIDATES: fill main_issue_candidates.scores and .reasons as arrays of 9 in this order: S1,S2,S3,S4,F1,F2,T1,T2,T3. Each reason is one line naming where in the frame.',
    'Score 0–3 against the stated intention. 3 = what an experienced judge would point out first at normal viewing size, because it pulls attention from the subject or works against the intention — the photo need not be ruined. 2 = noticeable but secondary. 1 = minor refinement. 0 = not present.',
    'Score 3 anchors: in headshots/portraits, clothing or background brighter than the face; a busy pattern or strong lines behind heads that compete with the faces; in symmetrical/pattern pictures, an unbalanced corner or side; an out-of-focus element between the camera and the subject that crosses the route to it.',
    'Natural irregularity in landscapes or nature is not a distraction. No main issue only when nothing reaches 3 under these definitions.',
    ORDER.map((k) => `${k}. ${LABELS[k]}`).join(' '),
    cal.length ? `Alan calibration (score 3 examples, not this photo): ${cal.join('; ')}.` : '',
    'The main issue is the first code in that order with score 3. If none score 3, step4.no_main_issue true and headline exactly "No main issue: refinements only". step4.headline must describe that selected code.'
  ].filter(Boolean).join(' ');
}

const CHECKLIST_PROMPT = checklistPrompt(null);

function checklistEnabled(criteria) {
  return !!(criteria && criteria.main_issue_checklist);
}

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

function shapeAfterChecklist(data) {
  const check = applyChecklistSelection(data);
  if (!check.applied) return { data, check };
  let next = check.data;
  const { demoteMainAreas, repairMainIssueShape } = require('./v26-backstops');
  if (next.step4 && next.step4.no_main_issue) {
    const edits = Array.isArray(next.edits) ? [...next.edits] : [];
    if (edits[0] && !/^refinement:/i.test(String(edits[0]))) {
      edits[0] = `Refinement: ${String(edits[0]).replace(/^main issue:\s*/i, '')}`;
    }
    next = {
      ...next,
      edits,
      main_issue_stage: 'none',
      judgement_areas: demoteMainAreas(next.judgement_areas)
    };
  } else {
    next = repairMainIssueShape(next).data;
  }
  return { data: next, check };
}

module.exports = {
  ORDER,
  LABELS,
  CALIBRATION,
  MAIN_ISSUE_CANDIDATES_SCHEMA,
  CHECKLIST_PROMPT,
  calibrationLines,
  calibrationLinesBySha1,
  linesFromRows,
  loadCalibrationLines,
  checklistPrompt,
  checklistEnabled,
  normalizeCandidates,
  pickWinner,
  applyChecklistSelection,
  shapeAfterChecklist
};
