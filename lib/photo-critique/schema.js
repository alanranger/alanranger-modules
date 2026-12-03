/** Structured critique JSON shape expected from the model (and from mock). */

function isStr(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isArr(v, min = 0) {
  return Array.isArray(v) && v.length >= min;
}

function tagOk(t) {
  return t && isStr(t.question) && isStr(t.judgement_area);
}

function stepOk(s) {
  return s && isStr(s.body) && tagOk(s.tags)
    && isStr(s.why_it_matters)
    && s.lesson_link && isStr(s.lesson_link.title) && isStr(s.lesson_link.url);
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
    return 'missing steps 1–4 (need why_it_matters + lesson_link)';
  }
  if (!isArr(data.technique_lines, 1)) return 'technique_lines';
  if (!isArr(data.edits, 1) || data.edits.length > 4) return 'edits';
  if (!isStr(data.next_time_habit)) return 'next_time_habit';
  if (!isArr(data.four_questions, 4) || data.four_questions.length !== 4) return 'four_questions';
  if (!data.four_questions.every((q) => isStr(q.question) && isStr(q.answer) && Number(q.step) >= 1)) {
    return 'four_questions.step';
  }
  if (!isArr(data.judgement_areas, 4) || data.judgement_areas.length !== 4) return 'judgement_areas';
  if (!data.judgement_areas.every((j) => isStr(j.area) && isStr(j.question) && isStr(j.answer) && isStr(j.status) && Number(j.step) >= 1)) {
    return 'judgement_areas.step';
  }
  if (!isStr(data.diagnosis_type)) return 'diagnosis_type';
  if (!isStr(data.principle)) return 'principle';
  if (!isStr(data.photo_description)) return 'photo_description';
  if (!isStr(data.title)) return 'title';
  return null;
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
      body: intention ? `You were after: “${intent}”.` : `Confirmed intention: “${intent}”.`,
      why_it_matters: 'Naming the intention keeps every later judgement honest.',
      lesson_link: {
        title: 'What Is Intention in Photography',
        url: 'https://www.alanranger.com/blog-on-photography/what-is-framing-in-photography'
      },
      tags: { question: 'What made you stop?', judgement_area: 'Intention' }
    },
    step2: {
      body: 'The eye enters left, pauses on the subject, then leaves through a bright patch on the right edge.',
      why_it_matters: 'If the eye leaves early, the intention never lands.',
      lesson_link: {
        title: 'Where Does the Eye Go',
        url: 'https://www.alanranger.com/blog-on-photography/what-is-framing-in-photography'
      },
      tags: { question: 'Where does the eye go?', judgement_area: 'Observation' }
    },
    step3: {
      body: 'The light on the subject supports the mood you named. Separation from the mid-ground is mostly clean.',
      why_it_matters: 'What already works is the scaffold for the edit.',
      lesson_link: {
        title: 'Seeing What Works',
        url: 'https://www.alanranger.com/blog-on-photography/what-is-framing-in-photography'
      },
      tags: { question: "What's working?", judgement_area: 'Restraint' }
    },
    step4: {
      body: 'The bright patch on the right edge pulls harder than the subject and weakens the intention.',
      why_it_matters: 'Viewers follow luminance before story. Fixing this restores the purpose of the frame.',
      lesson_link: {
        title: 'What Is Framing in Photography',
        url: 'https://www.alanranger.com/blog-on-photography/what-is-framing-in-photography'
      },
      tags: { question: 'What is holding it back?', judgement_area: 'Judgement' }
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
    four_questions: [
      { question: 'What made you stop?', answer: intent, step: 1 },
      { question: 'Where does the eye go?', answer: 'Subject first, then the bright right edge.', step: 2 },
      { question: "What's working?", answer: 'Mood and subject light.', step: 3 },
      { question: 'What is holding it back?', answer: 'Bright right-edge competition.', step: 4 }
    ],
    judgement_areas: [
      { area: 'Intention', question: 'Is the purpose clear?', answer: 'Yes once named.', status: 'ok', step: 1 },
      { area: 'Restraint', question: 'Is anything competing?', answer: 'Yes — bright right edge.', status: 'attention', step: 4 },
      { area: 'Observation', question: 'Did you see the edges?', answer: 'The right edge still needs work.', status: 'attention', step: 2 },
      { area: 'Judgement', question: 'Is the main issue named?', answer: 'Edge luminance competition.', status: 'ok', step: 4 }
    ],
    diagnosis_type: 'competition',
    principle: '07 Frame edges',
    photo_description: 'A quiet scene with a clear subject and one bright competing edge.'
  };
}

module.exports = { validateCritique, mockCritique };
