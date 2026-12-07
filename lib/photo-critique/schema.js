/** Structured critique JSON shape expected from the model (and from mock). */

const { lessonOf } = require('./lessons');
const { firstSentenceHeadline } = require('./critique-text');

const QUESTION_IDS = ['matters', 'in_frame', 'leave_out', 'intended'];
const AREA_IDS = ['purpose_feeling', 'attention_structure', 'relationships', 'review_refinement'];
const AREA_STATUSES = ['strength', 'fine', 'main_issue', 'room_to_improve'];

const TECHNIQUE_STATUSES = ['ok', 'warn', 'unknown'];
const MAIN_ISSUE_STAGES = ['see', 'feel', 'technique', 'none'];
const STEP2_POINTS_MIN = 6;
const STEP3_POINTS_MIN = 3;

const WORD_LIMITS = {
  'at_a_glance.see.sentence': 20,
  'at_a_glance.feel.sentence': 20,
  'at_a_glance.technique.sentence': 20,
  'four_questions.matters.answer': 15,
  'four_questions.in_frame.answer': 15,
  'four_questions.leave_out.answer': 15,
  'four_questions.intended.answer': 15,
  'judgement_areas.purpose_feeling.answer': 15,
  'judgement_areas.attention_structure.answer': 15,
  'judgement_areas.relationships.answer': 15,
  'judgement_areas.review_refinement.answer': 15,
  technique_line: 10,
  stage_because: 30,
  step4_headline: 25
};

function isStr(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isArr(v, min = 0) {
  return Array.isArray(v) && v.length >= min;
}

function wordCount(s) {
  return String(s || '').trim().split(/\s+/).filter(Boolean).length;
}

function stepOk(s) {
  return s && isStr(s.body)
    && QUESTION_IDS.includes(s.question_id)
    && isArr(s.area_ids, 1)
    && s.area_ids.every((id) => AREA_IDS.includes(id))
    && isStr(s.why_it_matters)
    && (Number.isFinite(Number(s.lesson_id)) || s.lesson_id === 'simplification');
}

function stepsOk(steps) {
  if (Array.isArray(steps) && steps.length >= 1) {
    return steps.every((n) => Number(n) >= 1 && Number(n) <= 5);
  }
  // legacy single step
  return Number(steps) >= 1 && Number(steps) <= 5;
}

function fqOk(fq) {
  if (!fq || typeof fq !== 'object' || Array.isArray(fq)) return false;
  return QUESTION_IDS.every((id) => {
    const q = fq[id];
    return q && isStr(q.answer) && stepsOk(q.steps != null ? q.steps : q.step);
  });
}

function jaOk(ja, noMainIssue) {
  if (!ja || typeof ja !== 'object' || Array.isArray(ja)) return false;
  let mains = 0;
  const ok = AREA_IDS.every((id) => {
    const a = ja[id];
    if (!a || !isStr(a.answer) || !AREA_STATUSES.includes(a.status)) return false;
    if (!stepsOk(a.steps != null ? a.steps : a.step)) return false;
    if (a.status === 'main_issue') mains += 1;
    return true;
  });
  return ok && (noMainIssue ? mains === 0 : mains === 1);
}

function techniqueLineValid(line) {
  if (!line || !isStr(line.text)) return false;
  if (line.status != null) return TECHNIQUE_STATUSES.includes(line.status);
  return typeof line.ok === 'boolean';
}

function step2PointOk(p) {
  return p && isStr(p.label) && isStr(p.text) && ['ok', 'warn'].includes(p.status);
}

function step3PointOk(p) {
  return p && isStr(p.text);
}

function stageVerdictsOk(sv) {
  if (!sv || typeof sv !== 'object') return false;
  const see = sv.see;
  const feel = sv.feel;
  const technique = sv.technique;
  if (!see || !['clear', 'partly'].includes(see.verdict) || !isStr(see.because)) return false;
  if (!feel || !['clear', 'partly'].includes(feel.verdict) || !isStr(feel.because)) return false;
  if (!technique || !['sound', 'borderline'].includes(technique.verdict) || !isStr(technique.because)) {
    return false;
  }
  return true;
}

function usesNewVerdictSchema(data) {
  return Boolean(data.stage_verdicts && data.main_issue_stage);
}

function pickAllowed(value, allowed, fallback) {
  const raw = String(value || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (allowed.includes(raw)) return raw;
  const hit = allowed.find((a) => raw.includes(a) || a.includes(raw));
  return hit || fallback;
}

function normalizeStepFields(step, fallbackQuestion) {
  if (!step || typeof step !== 'object') return step;
  const question_id = pickAllowed(step.question_id, QUESTION_IDS, fallbackQuestion);
  let area_ids = Array.isArray(step.area_ids)
    ? step.area_ids.map((id) => pickAllowed(id, AREA_IDS, null)).filter(Boolean)
    : [];
  if (!area_ids.length) area_ids = ['attention_structure'];
  const lessonNum = Number(step.lesson_id);
  const lesson_id = Number.isFinite(lessonNum) ? lessonNum : 30;
  let body = step.body;
  if (!isStr(body) && Array.isArray(step.points)) {
    body = step.points.map((p) => (p && p.text) || '').filter(Boolean).join(' ').trim();
  }
  if (!isStr(body) && isStr(step.headline)) body = String(step.headline).trim();
  if (!isStr(body) && isStr(step.why_it_matters)) body = String(step.why_it_matters).trim();
  if (!isStr(body)) body = 'See the detail for this step.';
  let why = step.why_it_matters;
  if (!isStr(why)) why = 'See Step 4.';
  return { ...step, question_id, area_ids, lesson_id, body, why_it_matters: why };
}

/**
 * After API schemas dropped enums (grammar limit), coerce allowed string values in code.
 * Returns { data, fixes[] }.
 */
function normalizeCritiqueEnums(data) {
  if (!data || typeof data !== 'object') return { data, fixes: [] };
  const fixes = [];
  const out = { ...data };
  if (out.at_a_glance && typeof out.at_a_glance === 'object') {
    const glance = { ...out.at_a_glance };
    for (const k of ['see', 'feel', 'technique']) {
      const st = glance[k];
      if (!st || typeof st !== 'object') continue;
      const status = pickAllowed(st.status, ['ok', 'attention'], 'attention');
      if (status !== st.status) fixes.push({ type: 'glance_status', stage: k, to: status });
      glance[k] = { ...st, status };
    }
    out.at_a_glance = glance;
  }
  const qFallback = ['matters', 'in_frame', 'leave_out', 'intended'];
  for (let i = 1; i <= 4; i += 1) {
    const key = `step${i}`;
    if (!out[key]) continue;
    const before = out[key];
    out[key] = normalizeStepFields(before, qFallback[i - 1]);
    if (out[key].question_id !== before.question_id || JSON.stringify(out[key].area_ids) !== JSON.stringify(before.area_ids)) {
      fixes.push({ type: 'step_ids', step: i, question_id: out[key].question_id, area_ids: out[key].area_ids });
    }
  }
  if (out.step2 && typeof out.step2 === 'object') {
    let points = Array.isArray(out.step2.points) ? out.step2.points.filter((p) => p && typeof p === 'object') : [];
    points = points.map((p, i) => {
      const status = pickAllowed(p.status, ['ok', 'warn'], 'warn');
      const label = isStr(p.label) ? String(p.label).trim() : `Point ${i + 1}`;
      const text = isStr(p.text) ? String(p.text).trim() : '';
      if (status !== p.status || label !== p.label || text !== p.text) {
        fixes.push({ type: 'step2_point_fix', index: i, status, label });
      }
      return { ...p, status, label, text };
    }).filter((p) => isStr(p.text));
    // No silent from-body invent for new critiques — display helper covers old rows.
    if (!points.length) fixes.push({ type: 'step2_points_missing' });
    out.step2 = { ...out.step2, points };
  }
  if (out.step3 && typeof out.step3 === 'object') {
    let points = Array.isArray(out.step3.points) ? out.step3.points.filter((p) => p && typeof p === 'object') : [];
    points = points.map((p) => {
      const text = isStr(p.text) ? String(p.text).trim() : '';
      return { ...p, text };
    }).filter((p) => isStr(p.text));
    if (!points.length) fixes.push({ type: 'step3_points_missing' });
    out.step3 = { ...out.step3, points };
  }
  if (out.step4 && typeof out.step4 === 'object' && !isStr(out.step4.headline) && isStr(out.step4.body)) {
    out.step4 = {
      ...out.step4,
      headline: firstSentenceHeadline(String(out.step4.body).trim(), 140)
    };
    fixes.push({ type: 'step4_headline_from_body' });
  }
  if (out.stage_verdicts && typeof out.stage_verdicts === 'object') {
    const sv = { ...out.stage_verdicts };
    for (const k of ['see', 'feel']) {
      const row = sv[k];
      if (!row) continue;
      const verdict = pickAllowed(row.verdict, ['clear', 'partly'], 'partly');
      if (verdict !== row.verdict) fixes.push({ type: 'stage_verdict', stage: k, to: verdict });
      sv[k] = { ...row, verdict };
    }
    if (sv.technique) {
      const verdict = pickAllowed(sv.technique.verdict, ['sound', 'borderline'], 'borderline');
      if (verdict !== sv.technique.verdict) fixes.push({ type: 'stage_verdict', stage: 'technique', to: verdict });
      sv.technique = { ...sv.technique, verdict };
    }
    out.stage_verdicts = sv;
  }
  if (out.main_issue_stage != null) {
    const main = pickAllowed(out.main_issue_stage, MAIN_ISSUE_STAGES, 'see');
    if (main !== out.main_issue_stage) fixes.push({ type: 'main_issue_stage', to: main });
    out.main_issue_stage = main;
  }
  if (out.judgement_areas && typeof out.judgement_areas === 'object') {
    const ja = { ...out.judgement_areas };
    for (const id of AREA_IDS) {
      const row = ja[id];
      if (!row) continue;
      const status = pickAllowed(row.status, AREA_STATUSES, 'fine');
      if (status !== row.status) fixes.push({ type: 'ja_status', area: id, to: status });
      ja[id] = { ...row, status };
    }
    out.judgement_areas = ja;
  }
  if (out.comparison && typeof out.comparison === 'object') {
    const allowed = ['fixed', 'largely_fixed', 'partly', 'not_yet'];
    const status = pickAllowed(out.comparison.parent_issue_status, allowed, 'partly');
    if (status !== out.comparison.parent_issue_status) {
      fixes.push({ type: 'comparison_status', to: status });
    }
    out.comparison = { ...out.comparison, parent_issue_status: status };
  }
  return { data: out, fixes };
}

function validateCritique(data) {
  if (!data || typeof data !== 'object') return 'not an object';
  if (!data.at_a_glance || !['see', 'feel', 'technique'].every((k) => data.at_a_glance[k])) {
    return 'missing at_a_glance stages';
  }
  for (const k of ['see', 'feel', 'technique']) {
    const st = data.at_a_glance[k];
    if (!isStr(st.sentence) || !['ok', 'attention'].includes(st.status)) return `bad at_a_glance.${k}`;
  }
  for (const n of [1, 2, 3, 4]) {
    if (!stepOk(data[`step${n}`])) {
      return `missing step${n} (need question_id, area_ids, why_it_matters, lesson_id)`;
    }
  }
  const newSchema = usesNewVerdictSchema(data);
  if (newSchema) {
    if (!MAIN_ISSUE_STAGES.includes(data.main_issue_stage)) return 'main_issue_stage';
    if (!stageVerdictsOk(data.stage_verdicts)) return 'stage_verdicts';
    if (!isArr(data.step2.points, STEP2_POINTS_MIN)) {
      return `step2.points need ≥${STEP2_POINTS_MIN} (got ${Array.isArray(data.step2?.points) ? data.step2.points.length : 0})`;
    }
    if (!data.step2.points.every(step2PointOk)) return 'step2.points invalid item';
    if (!isArr(data.step3.points, STEP3_POINTS_MIN)) {
      return `step3.points need ≥${STEP3_POINTS_MIN} (got ${Array.isArray(data.step3?.points) ? data.step3.points.length : 0})`;
    }
    if (!data.step3.points.every(step3PointOk)) return 'step3.points invalid item';
    if (!isStr(data.step4.headline)) return 'step4.headline';
    if (!isArr(data.technique_lines, 1) || !data.technique_lines.every((l) => l && TECHNIQUE_STATUSES.includes(l.status))) {
      return 'technique_lines status';
    }
  } else if (!isArr(data.technique_lines, 1) || !data.technique_lines.every(techniqueLineValid)) {
    return 'technique_lines';
  }
  if (!isArr(data.edits, 1) || data.edits.length > 4) return 'edits';
  if (!isStr(data.next_time_habit)) return 'next_time_habit';
  if (!fqOk(data.four_questions)) return 'four_questions keyed object';
  if (!jaOk(data.judgement_areas, !!(data.step4 && data.step4.no_main_issue))) {
    return 'judgement_areas keyed (exactly one main_issue, or none when no_main_issue)';
  }
  if (!isStr(data.diagnosis_type)) return 'diagnosis_type';
  if (!isStr(data.principle)) return 'principle';
  if (!isStr(data.photo_description)) return 'photo_description';
  if (!isStr(data.title)) return 'title';
  return null;
}

/** Raw measurement patterns that should live in `detail`, not member-facing text. */
const MEASUREMENT_RE = /\bp\d+(?:\.\d+)?\b|\/255|\b\d{1,3}\/\d{1,3}\/\d{1,3}\b|\bpx\b|\brow\s+\d|\bcolumn\s+\d|\b\d{2,}\s*points?\b|\bat\s+\d+\/255\b|\bmean_sat\b|\bp95_sat\b|\bpct_high\b|\bchroma\b|\bsat\s*[:=]\s*\d/i;

function hasMeasurement(s) {
  return MEASUREMENT_RE.test(String(s || ''));
}

/** Soft check — never strips; returns field paths with measurement patterns in plain text. */
function collectNumbersInText(data) {
  const hits = [];
  if (!data || typeof data !== 'object') return hits;
  for (const k of ['see', 'feel', 'technique']) {
    if (hasMeasurement(data.at_a_glance?.[k]?.sentence)) {
      hits.push({ field: `at_a_glance.${k}.sentence` });
    }
  }
  for (const key of ['step1', 'step2', 'step3', 'step4']) {
    if (hasMeasurement(data[key]?.body)) hits.push({ field: `${key}.body` });
    if (hasMeasurement(data[key]?.why_it_matters)) hits.push({ field: `${key}.why_it_matters` });
  }
  (data.technique_lines || []).forEach((line, i) => {
    if (hasMeasurement(line?.text)) hits.push({ field: `technique_lines[${i}].text` });
  });
  (data.edits || []).forEach((e, i) => {
    // edit amounts like −0.3 exposure are allowed; flag only RGB / percentile style
    if (hasMeasurement(e) && !/[−\-]?\d+(?:\.\d+)?\s*(exposure|ev|stops?|highlights?|shadows?|contrast|saturation|vibrance|clarity|temp|tint)/i.test(String(e))) {
      hits.push({ field: `edits[${i}]` });
    }
  });
  const fq = data.four_questions || {};
  for (const id of QUESTION_IDS) {
    if (hasMeasurement(fq[id]?.answer)) hits.push({ field: `four_questions.${id}.answer` });
  }
  const ja = data.judgement_areas || {};
  for (const id of AREA_IDS) {
    if (hasMeasurement(ja[id]?.answer)) hits.push({ field: `judgement_areas.${id}.answer` });
  }
  return hits;
}

/** Soft word-limit check — never truncates; returns field names that exceeded limits. */
function collectOverLength(data) {
  const overs = [];
  if (!data || typeof data !== 'object') return overs;
  const titleWords = wordCount(data.title);
  if (titleWords > 8) overs.push({ field: 'title', words: titleWords, limit: 8 });
  for (const k of ['see', 'feel', 'technique']) {
    const path = `at_a_glance.${k}.sentence`;
    const n = wordCount(data.at_a_glance?.[k]?.sentence);
    if (n > WORD_LIMITS[path]) overs.push({ field: path, words: n, limit: WORD_LIMITS[path] });
  }
  for (const id of QUESTION_IDS) {
    const path = `four_questions.${id}.answer`;
    const n = wordCount(data.four_questions?.[id]?.answer);
    if (n > WORD_LIMITS[path]) overs.push({ field: path, words: n, limit: WORD_LIMITS[path] });
  }
  for (const id of AREA_IDS) {
    const path = `judgement_areas.${id}.answer`;
    const n = wordCount(data.judgement_areas?.[id]?.answer);
    if (n > WORD_LIMITS[path]) overs.push({ field: path, words: n, limit: WORD_LIMITS[path] });
  }
  (data.technique_lines || []).forEach((line, i) => {
    const n = wordCount(line?.text);
    if (n > WORD_LIMITS.technique_line) {
      overs.push({ field: `technique_lines[${i}]`, words: n, limit: WORD_LIMITS.technique_line });
    }
  });
  if (isStr(data.step4?.headline)) {
    const n = wordCount(data.step4.headline);
    if (n > WORD_LIMITS.step4_headline) {
      overs.push({ field: 'step4.headline', words: n, limit: WORD_LIMITS.step4_headline });
    }
  }
  for (const key of ['see', 'feel', 'technique']) {
    const b = data.stage_verdicts?.[key]?.because;
    if (!isStr(b)) continue;
    const n = wordCount(b);
    if (n > WORD_LIMITS.stage_because) {
      overs.push({ field: `stage_verdicts.${key}.because`, words: n, limit: WORD_LIMITS.stage_because });
    }
  }
  return overs;
}

/** Unknown lesson_ids on steps — do not invent links. */
function collectUnknownLessons(data) {
  const bad = [];
  for (const key of ['step1', 'step2', 'step3', 'step4']) {
    const id = data?.[key]?.lesson_id;
    if (id != null && !lessonOf(id)) bad.push({ step: key, lesson_id: id });
  }
  return bad;
}

function mockCritique({ intention, genre, route }) {
  const intent = intention || 'the quiet of early light on the subject';
  return {
    title: genre ? `${genre} study` : 'Quiet subject study',
    route: route || (intention ? 'A' : 'B'),
    detected_genre: genre || 'Landscape',
    suggested_intentions: intention ? null : [
      'the quiet of the early light',
      'the weight of waiting in the frame',
      'a small subject holding a large space'
    ],
    at_a_glance: {
      see: { sentence: 'The eye finds the subject, then drifts to a bright edge.', status: 'attention', step_range: '1–2' },
      feel: { sentence: 'A real mood is present, held back by one competing bright area.', status: 'attention', step_range: '3–4' },
      technique: { sentence: 'Focus and tone are usable; edge control needs a pass.', status: 'ok', step_range: '5' }
    },
    step1: {
      body: 'Keep every later judgement honest against that purpose.',
      why_it_matters: 'Naming the intention keeps every later judgement honest.',
      lesson_id: 26,
      question_id: 'matters',
      area_ids: ['purpose_feeling'],
      detail: ''
    },
    step2: {
      body: 'The eye enters left, pauses on the subject, then leaves through a bright patch on the right edge.',
      why_it_matters: 'If the eye leaves early, the intention never lands.',
      lesson_id: 27,
      question_id: 'in_frame',
      area_ids: ['attention_structure'],
      detail: 'Right-edge patch: brightest region; p99.5 near the border.',
      points: [
        { label: 'Route', text: 'The eye finds the subject from the left.', status: 'ok' },
        { label: 'Separation', text: 'Subject stands clear of the mid-ground.', status: 'ok' },
        { label: 'Top edge', text: 'Top edge is clean.', status: 'ok' },
        { label: 'Right edge', text: 'A bright patch on the right edge pulls the eye away.', status: 'warn' },
        { label: 'Bottom edge', text: 'Bottom edge is quiet.', status: 'ok' },
        { label: 'Left edge', text: 'Left edge is clean.', status: 'ok' },
        { label: 'Distraction', text: 'The bright right patch competes with the subject.', status: 'warn' },
        { label: 'Horizon', text: 'Horizon sits level.', status: 'ok' }
      ]
    },
    step3: {
      body: 'The light on the subject supports the mood you named. Separation from the mid-ground is mostly clean.',
      why_it_matters: 'What already works is the scaffold for the edit.',
      lesson_id: 28,
      question_id: 'matters',
      area_ids: ['relationships'],
      detail: '',
      points: [
        { text: 'The light on the subject supports the mood you named.' },
        { text: 'Separation from the mid-ground is mostly clean.' },
        { text: 'The framing keeps the subject readable at a glance.' }
      ]
    },
    step4: {
      headline: 'The bright right edge outshines the subject and weakens the intention.',
      body: 'The bright patch on the right edge pulls harder than the subject and weakens the intention.',
      why_it_matters: 'Viewers follow luminance before story. Fixing this restores the purpose of the frame.',
      lesson_id: 27,
      question_id: 'intended',
      area_ids: ['attention_structure'],
      detail: 'Subject mid-tone vs right-edge peak; competition by luminance.'
    },
    stage_verdicts: {
      see: {
        verdict: 'partly',
        because: 'The eye reaches the subject but escapes through the bright right edge.'
      },
      feel: {
        verdict: 'clear',
        because: 'The subject light carries the quiet mood once the edge is tamed.'
      },
      technique: {
        verdict: 'borderline',
        because: 'Focus is fine but highlight control on the edge needs attention.'
      }
    },
    main_issue_stage: 'see',
    technique_lines: [
      { status: 'ok', text: 'Focus on the subject reads cleanly.', detail: '' },
      { status: 'ok', text: 'No heavy over-sharpening in the corners.', detail: '' },
      { status: 'warn', text: 'A small clipped highlight sits near the right edge.', detail: 'Clip cluster near right edge.' },
      { status: 'ok', text: 'Colour balance fits the stated mood.', detail: '' },
      { status: 'ok', text: 'Horizon looks level across the frame.', detail: '' },
      { status: 'warn', text: 'Bright edge fragment competes with the subject.', detail: 'Edge fragment brighter than subject.' }
    ],
    edits: [
      'Darken the bright right-edge patch so the subject stays the brightest area.',
      'Soft-dodge the subject slightly if it still sits too close in tone to the mid-ground.',
      'Check the four corners at 100% and remove any remaining crunchy sharpening.',
      'Add a very light vignette only if the surroundings still pull after the edge fix.'
    ],
    next_time_habit: 'Before you press the shutter, scan each edge for bright fragments that could outshine the subject.',
    four_questions: {
      matters: { answer: intent, steps: [1] },
      in_frame: { answer: 'Subject first, then the bright right edge.', steps: [2, 4] },
      leave_out: { answer: 'The bright right-edge patch.', steps: [2, 5] },
      intended: { answer: 'Partly — the edge still competes.', steps: [4] }
    },
    judgement_areas: {
      purpose_feeling: { status: 'fine', answer: 'Mood is present once named.', steps: [3] },
      attention_structure: { status: 'main_issue', answer: 'Bright right edge pulls harder than the subject.', steps: [4] },
      relationships: { status: 'strength', answer: 'Subject light supports the mood.', steps: [3] },
      review_refinement: { status: 'room_to_improve', answer: 'Edge still needs a darkening pass.', steps: [5] }
    },
    diagnosis_type: 'competition',
    principle: '07 Frame edges',
    photo_description: 'A quiet scene with a clear subject and one bright competing edge.'
  };
}

const TECH_LIMIT_RE = /\b(limit|limits|limited|too small|can'?t judge|cannot judge|muted|lacks|no true|shortfall|caveat|insufficient|not enough)\b/i;
const CANT_JUDGE_RE = /\b(can'?t judge|cannot judge|couldn'?t judge|not enough (detail|resolution)|too small to)\b/i;

function techniqueStatusFromLegacy(line) {
  const text = String(line.text || '');
  if (line.ok === true) {
    return TECH_LIMIT_RE.test(text) ? 'warn' : 'ok';
  }
  if (line.ok === false) {
    return CANT_JUDGE_RE.test(text) ? 'unknown' : 'warn';
  }
  return 'ok';
}

/**
 * Map legacy ok → status; mark unknown for can't-judge phrasing.
 * Returns { lines, fixes[] }.
 */
function normalizeTechniqueLines(techniqueLines) {
  const fixes = [];
  const lines = (techniqueLines || []).map((line, i) => {
    if (!line || typeof line !== 'object') return line;
    const text = String(line.text || '');
    let status = line.status;
    if (!TECHNIQUE_STATUSES.includes(status)) {
      const mapped = techniqueStatusFromLegacy(line);
      fixes.push({ type: 'technique_status_mapped', index: i, from: line.ok, to: mapped });
      status = mapped;
    } else if (status === 'ok' && TECH_LIMIT_RE.test(text)) {
      status = 'warn';
      fixes.push({ type: 'technique_ok_to_warn', index: i, text });
    } else if (status === 'warn' && CANT_JUDGE_RE.test(text)) {
      status = 'unknown';
      fixes.push({ type: 'technique_warn_to_unknown', index: i, text });
    }
    const { ok, ...rest } = line;
    return { ...rest, status, text, detail: line.detail != null ? line.detail : '' };
  });
  return { lines, fixes };
}

/** technique_lines with status warn (unknown excluded). */
function techniqueHasCountableWarn(lines) {
  return (lines || []).some((l) => l && l.status === 'warn');
}

function mainStageVerdictMustWarn(stage) {
  if (stage === 'technique') return { bad: 'sound', fixed: 'borderline' };
  return { bad: 'clear', fixed: 'partly' };
}

/**
 * Auto-correct inconsistent stage_verdicts vs points / technique / main_issue_stage.
 * Returns { data, fixes[] } (fixes suitable for attempt_log).
 */
function normalizeAndFixStageVerdicts(data) {
  if (!usesNewVerdictSchema(data)) return { data, fixes: [] };
  const fixes = [];
  const sv = {
    see: { ...data.stage_verdicts.see },
    feel: { ...data.stage_verdicts.feel },
    technique: { ...data.stage_verdicts.technique }
  };
  const mainStage = data.main_issue_stage;
  if (mainStage && mainStage !== 'none' && !data.step4?.no_main_issue) {
    const mainRule = mainStageVerdictMustWarn(mainStage);
    const mainSv = sv[mainStage];
    if (mainSv && mainSv.verdict === mainRule.bad) {
      sv[mainStage] = { ...mainSv, verdict: mainRule.fixed };
      fixes.push({ type: 'main_issue_stage_verdict', stage: mainStage, to: mainRule.fixed });
    }
  }
  const step2Warn = (data.step2?.points || []).some((p) => p && p.status === 'warn');
  if (step2Warn && sv.see?.verdict === 'clear') {
    sv.see = { ...sv.see, verdict: 'partly' };
    fixes.push({ type: 'see_clear_with_step2_warn' });
  }
  const techWarn = techniqueHasCountableWarn(data.technique_lines);
  if (techWarn && sv.technique?.verdict === 'sound') {
    sv.technique = { ...sv.technique, verdict: 'borderline' };
    fixes.push({ type: 'technique_sound_with_warn' });
  }
  if (!techWarn && sv.technique?.verdict === 'borderline') {
    sv.technique = { ...sv.technique, verdict: 'sound' };
    fixes.push({ type: 'technique_borderline_without_warn' });
  }
  return {
    data: { ...data, stage_verdicts: sv, main_issue_stage: mainStage },
    fixes
  };
}

/**
 * Legacy: force ok:false when text is a limitation but the model marked ok:true.
 * Returns { lines, conflicts[] }.
 */
function normalizeTechniqueOkFlags(techniqueLines) {
  const out = normalizeTechniqueLines(techniqueLines);
  const conflicts = out.fixes
    .filter((f) => f.type === 'technique_ok_to_warn')
    .map((f) => ({ index: f.index, text: f.text }));
  return { lines: out.lines, conflicts };
}

function pointsShortfall(data) {
  const s2 = Array.isArray(data?.step2?.points) ? data.step2.points.length : 0;
  const s3 = Array.isArray(data?.step3?.points) ? data.step3.points.length : 0;
  if (s2 < STEP2_POINTS_MIN) return `step2.points has ${s2}, need ≥${STEP2_POINTS_MIN}`;
  if (s3 < STEP3_POINTS_MIN) return `step3.points has ${s3}, need ≥${STEP3_POINTS_MIN}`;
  return null;
}

module.exports = {
  validateCritique,
  mockCritique,
  collectOverLength,
  collectUnknownLessons,
  collectNumbersInText,
  normalizeCritiqueEnums,
  normalizeTechniqueLines,
  normalizeAndFixStageVerdicts,
  normalizeTechniqueOkFlags,
  pointsShortfall,
  usesNewVerdictSchema,
  techniqueHasCountableWarn,
  TECH_LIMIT_RE,
  CANT_JUDGE_RE,
  hasMeasurement,
  MEASUREMENT_RE,
  wordCount,
  WORD_LIMITS,
  STEP2_POINTS_MIN,
  STEP3_POINTS_MIN,
  QUESTION_IDS,
  AREA_IDS,
  AREA_STATUSES,
  TECHNIQUE_STATUSES,
  MAIN_ISSUE_STAGES
};
