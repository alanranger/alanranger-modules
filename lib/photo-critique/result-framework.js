/** Fixed framework labels for the v8 result page — never from the model. */

export const QUESTION_IDS = ['matters', 'in_frame', 'leave_out', 'intended'];
export const AREA_IDS = ['purpose_feeling', 'attention_structure', 'relationships', 'review_refinement'];

export const FOUR_QUESTIONS = [
  { id: 'matters', label: 'What matters to you?', stepHint: '→ Step 1', href: '#step1' },
  { id: 'in_frame', label: "What's actually in the frame?", stepHint: '→ Steps 2 and 4', href: '#step2' },
  { id: 'leave_out', label: 'What could you leave out?', stepHint: '→ Step 5', href: '#step5' },
  { id: 'intended', label: 'Does it do what you intended?', stepHint: '→ Step 4', href: '#step4' }
];

export const JUDGEMENT_AREAS = [
  { id: 'purpose_feeling', name: 'Purpose & feeling', prompt: 'Does it carry a feeling?', href: '#step3' },
  { id: 'attention_structure', name: 'Attention & structure', prompt: 'Is the eye guided to what matters?', href: '#step4' },
  { id: 'relationships', name: 'Relationships', prompt: 'Do the elements work together?', href: '#step2' },
  { id: 'review_refinement', name: 'Review & refinement', prompt: 'Does the edit help or hinder?', href: '#step5' }
];

export const GLANCE_META = {
  see: { title: 'SEE', arrow: true, sub: 'What you noticed', steps: 'steps 1–2', stageSub: 'What you saw', href: '#see' },
  feel: { title: 'FEEL', arrow: true, sub: 'Does the feeling reach the viewer?', steps: 'steps 3–4', stageSub: 'Does the feeling reach the viewer?', href: '#feel' },
  technique: { title: 'TECHNIQUE', arrow: false, sub: 'Does the craft serve it?', steps: 'step 5', stageSub: 'Does the craft serve it?', href: '#technique' }
};

export const LESSONS = {
  26: { id: 26, short: 'Composition Rules', url: 'https://www.alanranger.com/blog-on-photography/mastering-photography-composition-rules' },
  27: { id: 27, short: 'Framing', url: 'https://www.alanranger.com/blog-on-photography/what-is-framing-in-photography' },
  28: { id: 28, short: 'Storytelling', url: 'https://www.alanranger.com/blog-on-photography/the-art-of-storytelling-photography' },
  29: { id: 29, short: 'Leading Lines', url: 'https://www.alanranger.com/blog-on-photography/what-are-leading-lines-in-photography' },
  30: { id: 30, short: 'Negative Space', url: 'https://www.alanranger.com/blog-on-photography/what-is-negative-space-in-photography' },
  31: { id: 31, short: 'Contrast', url: 'https://www.alanranger.com/blog-on-photography/what-is-contrast-in-photography' },
  32: { id: 32, short: 'Balance', url: 'https://www.alanranger.com/blog-on-photography/finding-your-compositional-balance' },
  33: { id: 33, short: 'Observation', url: 'https://www.alanranger.com/blog-on-photography/photography-is-an-art-of-observation' },
  34: { id: 34, short: 'Improve Composition', url: 'https://www.alanranger.com/blog-on-photography/how-to-improve-your-photography-composition' },
  35: { id: 35, short: 'Photography Style', url: 'https://www.alanranger.com/blog-on-photography/how-to-find-your-photography-style' },
  simplification: { id: 'simplification', short: 'Simplification', url: 'https://www.alanranger.com/blog-on-photography/simplifying-your-photography-composition' }
};

export const CROP_REGIONS = [
  'top-left', 'top-centre', 'top-right',
  'mid-left', 'centre', 'mid-right',
  'bottom-left', 'bottom-centre', 'bottom-right'
];

export function lessonOf(id) {
  if (id == null || id === '') return null;
  if (id === 'simplification') return LESSONS.simplification;
  const n = Number(id);
  return Number.isFinite(n) ? (LESSONS[n] || null) : null;
}

export function lessonChipLabel(lesson) {
  if (!lesson) return null;
  if (lesson.id === 'simplification') return `Lesson · ${lesson.short}`;
  return `Lesson ${String(lesson.id).padStart(2, '0')}, ${lesson.short}`;
}

export function questionById(id) {
  return FOUR_QUESTIONS.find((q) => q.id === id) || null;
}

export function areaById(id) {
  return JUDGEMENT_AREAS.find((a) => a.id === id) || null;
}

/** Support keyed objects (v8) and legacy arrays. */
export function frameworkAnswers(c) {
  const fq = c?.four_questions;
  const ja = c?.judgement_areas;
  const keyedFq = fq && !Array.isArray(fq);
  const keyedJa = ja && !Array.isArray(ja);
  return {
    fq: (id, i) => {
      if (keyedFq) return fq[id] || {};
      return (Array.isArray(fq) ? fq[i] : null) || {};
    },
    ja: (id, i) => {
      if (keyedJa) return ja[id] || {};
      return (Array.isArray(ja) ? ja[i] : null) || {};
    },
    keyed: keyedFq && keyedJa
  };
}

export function glanceVerdict(key, st) {
  const ok = st?.status === 'ok' || st?.status === 'clear';
  if (key === 'technique') {
    return ok
      ? { icon: '✓', label: 'Clear', color: '#10b981' }
      : { icon: '!', label: 'Borderline', color: '#fbbf24' };
  }
  return ok
    ? { icon: '✓', label: 'Clear', color: '#10b981' }
    : { icon: '!', label: 'Partly', color: '#fbbf24' };
}

export function judgementVerdict(raw) {
  const s = String(raw?.status || '').toLowerCase();
  if (s === 'strength' || s.includes('strength') || s === 'ok') {
    return { icon: '✓', label: 'Strength', color: '#10b981', main: false };
  }
  if (s === 'fine' || s.includes('fine')) {
    return { icon: '✓', label: 'Fine', color: '#10b981', main: false };
  }
  if (s === 'main_issue' || s.includes('main') || s.includes('attention')) {
    return { icon: '!', label: 'Main issue', color: '#fbbf24', main: true };
  }
  return { icon: '!', label: 'Room to improve', color: '#fbbf24', main: false };
}

/** Drop a leading restatement of the quoted intention from step1 body. */
export function stripIntentionRepeat(body, intention) {
  const text = String(body || '').trim();
  const intent = String(intention || '').trim();
  if (!text || !intent) return text;
  const esc = intent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `^(you\\s+(were\\s+after|wanted|named|chose)|confirmed\\s+intention)\\s*[:\\s]*[“"']?${esc}[”"']?\\.?\\s*`,
    'i'
  );
  const cleaned = text.replace(re, '').trim();
  return cleaned || text;
}

export function cropThumbsFromImages(images) {
  const out = [];
  for (let i = 0; i < 9; i += 1) {
    const src = images?.[`crop_thumb_${i}`] || images?.[`crop_${i}`];
    if (src) out.push({ src, label: CROP_REGIONS[i], i });
  }
  return out;
}
