/** Structured critique JSON shape expected from the model (and from mock). */

const { lessonOf } = require('./lessons');

const QUESTION_IDS = ['matters', 'in_frame', 'leave_out', 'intended'];
const AREA_IDS = ['purpose_feeling', 'attention_structure', 'relationships', 'review_refinement'];
const AREA_STATUSES = ['strength', 'fine', 'main_issue', 'room_to_improve'];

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
  technique_line: 10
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

function jaOk(ja) {
  if (!ja || typeof ja !== 'object' || Array.isArray(ja)) return false;
  let mains = 0;
  const ok = AREA_IDS.every((id) => {
    const a = ja[id];
    if (!a || !isStr(a.answer) || !AREA_STATUSES.includes(a.status)) return false;
    if (!stepsOk(a.steps != null ? a.steps : a.step)) return false;
    if (a.status === 'main_issue') mains += 1;
    return true;
  });
  return ok && mains === 1;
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
  if (!stepOk(data.step1) || !stepOk(data.step2) || !stepOk(data.step3) || !stepOk(data.step4)) {
    return 'missing steps 1–4 (need question_id, area_ids, why_it_matters, lesson_id)';
  }
  if (!isArr(data.technique_lines, 1)) return 'technique_lines';
  if (!isArr(data.edits, 1) || data.edits.length > 4) return 'edits';
  if (!isStr(data.next_time_habit)) return 'next_time_habit';
  if (!fqOk(data.four_questions)) return 'four_questions keyed object';
  if (!jaOk(data.judgement_areas)) return 'judgement_areas keyed (exactly one main_issue)';
  if (!isStr(data.diagnosis_type)) return 'diagnosis_type';
  if (!isStr(data.principle)) return 'principle';
  if (!isStr(data.photo_description)) return 'photo_description';
  if (!isStr(data.title)) return 'title';
  return null;
}

/** Soft word-limit check — never truncates; returns field names that exceeded limits. */
function collectOverLength(data) {
  const overs = [];
  if (!data || typeof data !== 'object') return overs;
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
    title: genre ? `${genre} study` : 'Photograph study',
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
      area_ids: ['purpose_feeling']
    },
    step2: {
      body: 'The eye enters left, pauses on the subject, then leaves through a bright patch on the right edge.',
      why_it_matters: 'If the eye leaves early, the intention never lands.',
      lesson_id: 27,
      question_id: 'in_frame',
      area_ids: ['attention_structure']
    },
    step3: {
      body: 'The light on the subject supports the mood you named. Separation from the mid-ground is mostly clean.',
      why_it_matters: 'What already works is the scaffold for the edit.',
      lesson_id: 28,
      question_id: 'matters',
      area_ids: ['relationships']
    },
    step4: {
      body: 'The bright patch on the right edge pulls harder than the subject and weakens the intention.',
      why_it_matters: 'Viewers follow luminance before story. Fixing this restores the purpose of the frame.',
      lesson_id: 27,
      question_id: 'intended',
      area_ids: ['attention_structure']
    },
    technique_lines: [
      { ok: true, text: 'Focus on the subject reads at 100%.' },
      { ok: true, text: 'No heavy over-sharpening in the corners.' },
      { ok: false, text: 'A small clipped highlight sits near the right edge.' },
      { ok: true, text: 'Colour balance is neutral enough for the stated mood.' },
      { ok: true, text: 'Horizon looks level across the frame.' },
      { ok: false, text: 'Bright edge fragment competes with the subject.' }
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

module.exports = {
  validateCritique,
  mockCritique,
  collectOverLength,
  collectUnknownLessons,
  wordCount,
  WORD_LIMITS,
  QUESTION_IDS,
  AREA_IDS,
  AREA_STATUSES
};
