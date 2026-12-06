/** Fixed framework labels for the v8 result page — never from the model. */

export const QUESTION_IDS = ['matters', 'in_frame', 'leave_out', 'intended'];
export const AREA_IDS = ['purpose_feeling', 'attention_structure', 'relationships', 'review_refinement'];

/** Fixed Alan's-question chip per step — ignore the model's question_id. */
export const STEP_QUESTION_ID = {
  1: 'matters',
  2: 'in_frame',
  3: null,
  4: 'intended',
  5: 'leave_out'
};

export const FOUR_QUESTIONS = [
  { id: 'matters', label: 'What matters to you?', defaultSteps: [1], href: '#step1' },
  { id: 'in_frame', label: "What's actually in the frame?", defaultSteps: [2, 4], href: '#step2' },
  { id: 'leave_out', label: 'What could you leave out?', defaultSteps: [2, 5], href: '#step5' },
  { id: 'intended', label: 'Does it do what you intended?', defaultSteps: [4], href: '#step4' }
];

export const JUDGEMENT_AREAS = [
  { id: 'purpose_feeling', name: 'Purpose & feeling', prompt: 'Does it carry a feeling?', defaultSteps: [3], href: '#step3' },
  { id: 'attention_structure', name: 'Attention & structure', prompt: 'Is the eye guided to what matters?', defaultSteps: [4], href: '#step4' },
  { id: 'relationships', name: 'Relationships', prompt: 'Do the elements work together?', defaultSteps: [2], href: '#step2' },
  { id: 'review_refinement', name: 'Review & refinement', prompt: 'Does the edit help or hinder?', defaultSteps: [5], href: '#step5' }
];

export const GLANCE_META = {
  see: { title: 'SEE', arrow: true, sub: 'What you noticed', stepNums: [1, 2], stageSub: 'What you saw', href: '#see' },
  feel: { title: 'FEEL', arrow: true, sub: 'Does the feeling reach the viewer?', stepNums: [3, 4], stageSub: 'Does the feeling reach the viewer?', href: '#feel' },
  technique: { title: 'TECHNIQUE', arrow: false, sub: 'Does the craft serve it?', stepNums: [5], stageSub: 'Does the craft serve it?', href: '#technique' }
};

const STATUS_RANK = { strength: 0, fine: 0, room_to_improve: 1, main_issue: 2 };

/** Brand orange — links, buttons, intention box border only. */
export const BRAND = '#E57200';

/** Stage wayfinding colours (never status). */
export const STAGE_COLOURS = {
  see: '#60a5fa',
  feel: '#c084fc',
  technique: '#2dd4bf'
};

/** Status colours — not brand orange. */
export const STATUS = {
  ok: '#22c55e',
  warn: '#facc15',
  main: '#f87171',
  mute: '#6b7280',
  chip: '#6b7280'
};

const CANT_JUDGE_RE = /\b(can'?t judge|cannot judge|couldn'?t judge|not enough (detail|resolution)|too small to)\b/i;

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

export function normalizeSteps(raw, fallback = []) {
  if (Array.isArray(raw?.steps) && raw.steps.length) {
    return raw.steps.map(Number).filter((n) => n >= 1 && n <= 5);
  }
  if (Number(raw?.step) >= 1) return [Number(raw.step)];
  return fallback;
}

export function worstAreaStatus(statuses) {
  let worst = 'fine';
  let rank = -1;
  for (const s of statuses) {
    const key = String(s || 'fine').toLowerCase();
    const r = STATUS_RANK[key] ?? 0;
    if (r > rank) {
      rank = r;
      worst = key === 'strength' ? 'strength' : key;
    }
  }
  return worst;
}

/** Stage verdict from linked area statuses (and technique lines for TECHNIQUE). Never from model status. */
export function stageVerdictFromAreas(stageKey, areasById, techniqueLines) {
  const stepNums = GLANCE_META[stageKey]?.stepNums || [];
  const statuses = [];
  for (const id of AREA_IDS) {
    const a = areasById?.[id];
    if (!a) continue;
    const steps = normalizeSteps(a, JUDGEMENT_AREAS.find((j) => j.id === id)?.defaultSteps || []);
    if (steps.some((n) => stepNums.includes(n))) statuses.push(a.status);
  }
  if (stageKey === 'technique') {
    const badTech = (techniqueLines || []).some((l) => {
      if (!l) return false;
      if (l.status === 'warn') return true;
      if (l.status === 'unknown' || l.status === 'ok') return false;
      return l.ok === false && !CANT_JUDGE_RE.test(String(l.text || ''));
    });
    if (badTech) statuses.push('room_to_improve');
  }
  // Legacy only: FEEL always includes step 4 diagnosis → never Clear
  if (stageKey === 'feel' && !statuses.some((s) => STATUS_RANK[s] >= 1)) {
    statuses.push('main_issue');
  }
  const worst = worstAreaStatus(statuses);
  const problem = (STATUS_RANK[worst] || 0) >= 1;
  if (stageKey === 'technique') {
    return problem
      ? { icon: '!', label: 'Borderline', color: STATUS.warn, ok: false }
      : { icon: '✓', label: 'Sound', color: STATUS.ok, ok: true };
  }
  return problem
    ? { icon: '!', label: 'Partly', color: STATUS.warn, ok: false }
    : { icon: '✓', label: 'Clear', color: STATUS.ok, ok: true };
}

function seeFeelVerdictDisplay(verdict) {
  const partly = String(verdict || '').toLowerCase() === 'partly';
  return partly
    ? { icon: '!', label: 'Partly', color: STATUS.warn, ok: false }
    : { icon: '✓', label: 'Clear', color: STATUS.ok, ok: true };
}

function techniqueVerdictDisplay(verdict) {
  const borderline = String(verdict || '').toLowerCase() === 'borderline';
  return borderline
    ? { icon: '!', label: 'Borderline', color: STATUS.warn, ok: false }
    : { icon: '✓', label: 'Sound', color: STATUS.ok, ok: true };
}

/**
 * Prefer model stage_verdicts; else legacy stageVerdictFromAreas (because null).
 */
export function resolveStageVerdict(c, stageKey, areasById) {
  const sv = c?.stage_verdicts?.[stageKey];
  const areas = areasById || c?.judgement_areas || c;
  if (sv && sv.verdict) {
    const base = stageKey === 'technique'
      ? techniqueVerdictDisplay(sv.verdict)
      : seeFeelVerdictDisplay(sv.verdict);
    return { ...base, because: sv.because || null };
  }
  const legacy = stageVerdictFromAreas(stageKey, areas, c?.technique_lines);
  return { ...legacy, because: null };
}

export function step2Points(step2) {
  const pts = step2?.points;
  if (Array.isArray(pts) && pts.length) return pts;
  return bodyToBullets(step2?.body).map((text, i) => ({
    label: i === 0 ? 'Route' : 'Note',
    text,
    status: 'ok'
  }));
}

export function step3Points(step3) {
  const pts = step3?.points;
  if (Array.isArray(pts) && pts.length) return pts;
  return bodyToBullets(step3?.body).map((text) => ({ text }));
}

export function techniqueLineDisplay(line) {
  if (!line) {
    return { icon: '?', label: 'Unknown', color: STATUS.mute, status: 'unknown' };
  }
  let status = line.status;
  if (!status) {
    const text = String(line.text || '');
    if (line.ok === true) status = 'ok';
    else if (line.ok === false && CANT_JUDGE_RE.test(text)) status = 'unknown';
    else if (line.ok === false) status = 'warn';
    else status = 'ok';
  }
  if (status === 'unknown') {
    return { icon: '?', label: "Couldn't judge", color: STATUS.mute, status: 'unknown' };
  }
  if (status === 'warn') {
    return { icon: '!', label: 'Worth fixing', color: STATUS.warn, status: 'warn' };
  }
  return { icon: '✓', label: 'Fine', color: STATUS.ok, status: 'ok' };
}

export function glanceVerdict(key, st) {
  // Legacy fallback if areas missing
  const ok = st?.status === 'ok' || st?.status === 'clear';
  if (key === 'technique') {
    return ok
      ? { icon: '✓', label: 'Sound', color: STATUS.ok }
      : { icon: '!', label: 'Borderline', color: STATUS.warn };
  }
  return ok
    ? { icon: '✓', label: 'Clear', color: STATUS.ok }
    : { icon: '!', label: 'Partly', color: STATUS.warn };
}

function statusToStepColour(status) {
  const s = String(status || 'fine').toLowerCase();
  if (s === 'main_issue' || s.includes('main')) return STATUS.main;
  if (s === 'room_to_improve' || s.includes('room') || s.includes('attention')) return STATUS.warn;
  return STATUS.ok;
}

/**
 * Single source of truth for step colour (badges, left bars, every Step chip).
 * @param {number} n step 1–5
 * @param {object} areasById keyed judgement areas (or full critique with .judgement_areas)
 */
export function stepColour(n, areasById) {
  const areas = areasById?.judgement_areas && !areasById.attention_structure
    ? areasById.judgement_areas
    : areasById;
  const step = Number(n);
  // Rose (STATUS.main) is reserved for Step 4 — the diagnosis. Other steps never use it,
  // so SEE's Step 2 pill can't look like "the main issue" when the text points to Step 4.
  if (step === 1) return STATUS.chip;
  if (step === 3) return STATUS.ok;
  if (step === 4) {
    if (areasById?.step4?.no_main_issue || areasById?.no_main_issue) return STATUS.ok;
    return STATUS.main;
  }
  if (step === 2) {
    const s = String(areas?.attention_structure?.status || 'room_to_improve').toLowerCase();
    if (s === 'main_issue' || s.includes('main') || s === 'room_to_improve' || s.includes('room')) {
      return STATUS.warn;
    }
    return STATUS.ok;
  }
  if (step === 5) {
    const s = String(areas?.review_refinement?.status || 'room_to_improve').toLowerCase();
    if (s === 'main_issue' || s.includes('main')) return STATUS.warn;
    return statusToStepColour(s);
  }
  return STATUS.mute;
}

function contrastOn(bg) {
  return bg === STATUS.chip || bg === STATUS.mute || bg === '#374151' ? '#f9fafb' : '#0b0f14';
}

/** Step heading badge/bar/label — colours from stepColour only. */
export function stepHeadingMeta(stepNum, areasById) {
  const n = Number(stepNum);
  const color = stepColour(n, areasById);
  const badgeFg = contrastOn(color);
  if (n === 1) {
    return {
      bar: color,
      badgeBg: color,
      badgeFg,
      label: 'Your intention',
      labelColor: '#9ca3af'
    };
  }
  if (n === 3) {
    return {
      bar: color,
      badgeBg: color,
      badgeFg,
      label: '✓ Working',
      labelColor: color
    };
  }
  if (n === 4) {
    const noMain = !!(areasById?.step4?.no_main_issue || areasById?.no_main_issue);
    return {
      bar: color,
      badgeBg: color,
      badgeFg,
      label: noMain ? '✓ Refinements' : '! Main issue',
      labelColor: color
    };
  }
  const status = n === 5
    ? String(areasById?.review_refinement?.status || 'room_to_improve').toLowerCase()
    : String(areasById?.attention_structure?.status || 'room_to_improve').toLowerCase();
  let label = '✓ Clear';
  if (n === 5) {
    if (status === 'main_issue' || status === 'room_to_improve') label = '! Edits to make';
    else label = '✓ Light touch';
  } else if (status === 'main_issue') {
    // Step 2 shows the eye-path problem; the named diagnosis lives in Step 4.
    label = '! See Step 4';
  } else if (status === 'room_to_improve') {
    label = '! Watch the edges';
  }
  return {
    bar: color,
    badgeBg: color,
    badgeFg,
    label,
    labelColor: color
  };
}

export function judgementVerdict(raw) {
  const s = String(raw?.status || '').toLowerCase();
  if (s === 'strength' || s.includes('strength') || s === 'ok') {
    return { icon: '✓', label: 'Strength', color: STATUS.ok, main: false };
  }
  if (s === 'fine' || s.includes('fine')) {
    return { icon: '✓', label: 'Fine', color: STATUS.ok, main: false };
  }
  if (s === 'main_issue' || s.includes('main')) {
    return { icon: '!', label: 'Main issue', color: STATUS.main, main: true };
  }
  return { icon: '!', label: 'Room to improve', color: STATUS.warn, main: false };
}

/** Chrome for the Step 4 panel: green refinements vs red main issue. */
export function step4PanelChrome(critique) {
  const noMain = !!(critique?.step4?.no_main_issue);
  if (noMain) {
    return {
      noMainIssue: true,
      border: STATUS.ok,
      background: '#0d1510',
      tag: 'Refinements',
      tagColor: STATUS.ok,
      tagBg: '#14301c',
      title: 'No main issue: refinements only',
      headingLabel: '✓ Refinements'
    };
  }
  return {
    noMainIssue: false,
    border: STATUS.main,
    background: '#130d11',
    tag: 'Main issue',
    tagColor: '#fecaca',
    tagBg: '#3b1215',
    title: 'The one thing holding it back',
    headingLabel: '! Main issue'
  };
}

/** Split critique body text into readable bullets (▪ markers, sentences, or one line). */
export function bodyToBullets(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  if (/[▪•]/.test(raw)) {
    return raw.split(/\s*[▪•]\s*/).map((s) => s.replace(/^[\-\u2013\u2014]\s*/, '').trim()).filter(Boolean);
  }
  const lines = raw.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (lines.length > 1) return lines;
  if (raw.length > 110) {
    const parts = raw.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [raw];
    const cleaned = parts.map((s) => s.trim()).filter((s) => s.length > 8);
    if (cleaned.length > 1) return cleaned;
  }
  return [raw];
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
