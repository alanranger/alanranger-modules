/**
 * Post-critique checks: verdict "because" must name a warn cause (distinctive words);
 * fixed feature families + any-subject warn/ok clashes for admin flags.
 */

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'under',
  'near', 'onto', 'have', 'has', 'had', 'are', 'was', 'were', 'been', 'being',
  'its', 'his', 'her', 'their', 'them', 'they', 'you', 'your', 'but', 'not',
  'only', 'also', 'than', 'then', 'when', 'where', 'which', 'while', 'about',
  'across', 'after', 'before', 'between', 'through', 'without', 'toward',
  'towards', 'still', 'very', 'just', 'more', 'most', 'some', 'any', 'each',
  'all', 'out', 'off', 'down', 'back', 'there', 'here', 'into', 'such', 'like',
  'photo', 'frame', 'image', 'picture', 'scene', 'view', 'shot', 'work', 'works',
  'reads', 'read', 'look', 'looks', 'looking', 'comes', 'come', 'goes', 'going',
  'sits', 'sit', 'sitting', 'stand', 'stands', 'standing', 'keep', 'keeps', 'make',
  'makes', 'made', 'does', 'done', 'well', 'good', 'fine', 'clean', 'clear',
  'rather', 'than', 'fault', 'small', 'large', 'little', 'much', 'same', 'other'
]);

/** Whole-scene / non-subject words that must not trigger subject_conflict. */
const SUBJECT_STOP = new Set([
  ...STOP,
  'photo', 'frame', 'image', 'picture', 'scene', 'view', 'shot', 'camera',
  'exposure', 'intention', 'subject', 'viewer', 'eye', 'gaze', 'attention'
]);

/**
 * Feature families: only flag when a warn text matches warnNeed AND an ok text
 * matches okNeed (true contradiction).
 */
const FEATURE_KEYWORDS = {
  sky_highlights: {
    warnNeed: /clip|clipped|clipping|blown|pure white|near-white|lost detail|featureless|detailless|without detail|textureless/i,
    okNeed: /no (meaningful )?clip|no clipped|no real clipping|highlights hold|highlights (are )?fine|suits the high-key|no clipping/i
  },
  edges: {
    warnNeed: /(edge|corner).{0,40}(pull|compet|bright|cut|crowd|cramp|distraction)|bright.{0,20}(edge|corner)/i,
    okNeed: /(edge|corner).{0,40}(clean|fine|ok|comfortable|nothing cut|no slivers)|(clean|empty).{0,20}(edge|water)/i
  },
  sharpness: {
    warnNeed: /etched|crunchy|wiry|over-?sharpen|halo|haloes|over.?sharp/i,
    okNeed: /no heavy over-sharpen|no over-?sharpen|sharpness (is )?fine|not over-?sharpened/i
  },
  colour_cast: {
    warnNeed: /cast|tint|magenta|green cast|wrong white balance|split-?tone/i,
    okNeed: /neutral|no (colour|color) (cast|tint)|white balance (is )?fine|clean neutral/i
  },
  horizon: {
    warnNeed: /tilt|tilted|crooked|wonky|not level|horizon.{0,20}(off|slope)/i,
    okNeed: /level|straight|no (visible )?tilt|horizon (looks )?level/i
  },
  noise: {
    warnNeed: /noise|noisy|grainy|heavy grain/i,
    okNeed: /noise-?free|clean.{0,20}noise|no (visible )?noise/i
  }
};

function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOP.has(w));
}

function phrases(text) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length - 1; i += 1) {
    const a = words[i];
    const b = words[i + 1];
    if (a.length < 3 || b.length < 3) continue;
    if (STOP.has(a) || STOP.has(b)) continue;
    out.push(`${a} ${b}`);
  }
  return out;
}

function okTextsForStage(data, stage) {
  if (stage === 'see') {
    return (data.step2?.points || [])
      .filter((p) => p && p.status === 'ok')
      .map((p) => `${p.label || ''} ${p.text || ''}`);
  }
  if (stage === 'feel') {
    return (data.step3?.points || []).map((p) => p?.text || '').filter(Boolean);
  }
  return (data.technique_lines || [])
    .filter((l) => l && l.status === 'ok')
    .map((l) => l.text || '');
}

/** Tokens/phrases that appear in warn items (and labels) but not in ok texts for that stage. */
function distinctiveWarnTokens(data, stage, warns) {
  const okBag = new Set();
  for (const t of okTextsForStage(data, stage)) {
    for (const w of tokens(t)) okBag.add(w);
    for (const p of phrases(t)) okBag.add(p);
  }
  const out = new Set();
  for (const w of warns) {
    const blob = `${w.label || ''} ${w.text || ''}`;
    for (const tok of [...tokens(blob), ...phrases(blob)]) {
      if (!okBag.has(tok)) out.add(tok);
    }
    const label = String(w.label || '').trim().toLowerCase();
    if (label) out.add(label);
  }
  return out;
}

function becauseCitesDistinctive(because, distinctive) {
  const blob = String(because || '').toLowerCase();
  const becTokens = new Set([...tokens(blob), ...phrases(blob)]);
  for (const d of distinctive) {
    if (becTokens.has(d)) return true;
    if (d.includes(' ') && blob.includes(d)) return true;
    if (!d.includes(' ') && blob.includes(d)) return true;
  }
  return false;
}

function warnItemsForStage(data, stage) {
  if (stage === 'see') {
    return (data.step2?.points || []).filter((p) => p && p.status === 'warn');
  }
  if (stage === 'feel') {
    const feelWarns = [];
    if (data.main_issue_stage === 'feel' && data.step4) {
      feelWarns.push({
        label: 'main issue',
        text: data.step4.headline || data.step4.body,
        status: 'warn'
      });
    }
    if (!feelWarns.length && data.stage_verdicts?.feel?.verdict === 'partly') {
      const bodyBits = [data.step3?.body, data.step4?.body, data.step4?.headline].filter(Boolean);
      feelWarns.push({ label: 'feel', text: bodyBits.join(' '), status: 'warn' });
    }
    return feelWarns;
  }
  const tech = (data.technique_lines || [])
    .filter((l) => l && l.status === 'warn')
    .map((l) => ({ label: '', text: l.text, status: 'warn' }));
  if (data.main_issue_stage === 'technique' && data.step4) {
    tech.push({ label: 'main issue', text: data.step4.headline || data.step4.body, status: 'warn' });
  }
  return tech;
}

function stripAsides(text) {
  return String(text || '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function wordCount(s) {
  return String(s || '').trim().split(/\s+/).filter(Boolean).length;
}

function lowerFirst(s) {
  const t = String(s || '').trim();
  if (!t) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

/** Trim to last sentence/clause boundary at or before maxWords; never mid-word. */
function trimAtBoundary(text, maxWords) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  const cut = words.slice(0, maxWords).join(' ');
  const boundaries = ['.', ';', ','];
  let best = -1;
  for (const b of boundaries) {
    const i = cut.lastIndexOf(b);
    if (i > best) best = i;
  }
  if (best >= 12) {
    let out = cut.slice(0, best + 1).trim();
    if (out.endsWith(',')) out = `${out.slice(0, -1).trim()}.`;
    return out;
  }
  return `${cut.replace(/[,:;]+$/, '').trim()}.`;
}

/**
 * Member-facing because: warn texts only (no labels), natural join, whole sentences.
 */
function rewriteBecause(warns) {
  const soft = 30;
  const hard = 45;
  const texts = warns
    .map((w) => stripAsides(w.text || ''))
    .filter(Boolean)
    .slice(0, 2);
  if (!texts.length) return null;

  function withStop(s) {
    const body = String(s || '').replace(/[.!?]+$/, '').trim();
    return `${body}.`;
  }

  if (texts.length === 1) {
    const one = texts[0];
    if (wordCount(one) <= hard) return lowerFirst(withStop(one));
    return lowerFirst(trimAtBoundary(one, hard));
  }

  let joined = `${texts[0].replace(/[.!?]+$/, '')}, and ${lowerFirst(texts[1].replace(/[.!?]+$/, ''))}.`;
  if (wordCount(joined) <= soft) return lowerFirst(joined);

  // Prefer first warn alone if joining overflows; keep it whole up to hard limit.
  const first = texts[0];
  if (wordCount(first) <= hard) return lowerFirst(withStop(first));
  return lowerFirst(trimAtBoundary(first, hard));
}

/**
 * Ensure partly/borderline because cites a distinctive warn cause; else repair or flip.
 */
function repairStageBecauses(data) {
  if (!data?.stage_verdicts) return { data, fixes: [] };
  const fixes = [];
  const sv = {
    see: { ...data.stage_verdicts.see },
    feel: { ...data.stage_verdicts.feel },
    technique: { ...data.stage_verdicts.technique }
  };
  const stages = [
    { key: 'see', bad: 'partly', good: 'clear' },
    { key: 'feel', bad: 'partly', good: 'clear' },
    { key: 'technique', bad: 'borderline', good: 'sound' }
  ];
  for (const { key, bad, good } of stages) {
    const row = sv[key];
    if (!row || row.verdict !== bad) continue;
    const warns = warnItemsForStage(data, key);
    if (!warns.length) {
      sv[key] = { ...row, verdict: good };
      fixes.push({ type: 'because_repair', stage: key, action: 'verdict_to_clear', to: good });
      continue;
    }
    const because = String(row.because || '');
    const distinctive = distinctiveWarnTokens(data, key, warns);
    if (becauseCitesDistinctive(because, distinctive)) continue;
    const next = rewriteBecause(warns);
    if (!next) continue;
    sv[key] = { ...row, because: next };
    fixes.push({
      type: 'because_repair',
      stage: key,
      action: 'rewrite_because',
      from: because.slice(0, 120),
      to: next.slice(0, 120)
    });
  }
  return { data: { ...data, stage_verdicts: sv }, fixes };
}

function textsByStatus(data) {
  const warn = [];
  const ok = [];
  for (const p of data.step2?.points || []) {
    const t = String(p?.text || '');
    const label = String(p?.label || '');
    if (p?.status === 'warn') warn.push({ section: 'step2', text: t, label });
    if (p?.status === 'ok') ok.push({ section: 'step2', text: t, label });
  }
  for (const l of data.technique_lines || []) {
    const t = String(l?.text || '');
    if (l?.status === 'warn') warn.push({ section: 'technique', text: t, label: '' });
    if (l?.status === 'ok') ok.push({ section: 'technique', text: t, label: '' });
  }
  return { warn, ok };
}

function findFeatureFlags(data) {
  const { warn, ok } = textsByStatus(data);
  const flags = [];
  for (const [feature, rules] of Object.entries(FEATURE_KEYWORDS)) {
    const warnHits = warn.filter((w) => rules.warnNeed.test(w.text));
    const okHits = ok.filter((o) => rules.okNeed.test(o.text));
    if (!warnHits.length || !okHits.length) continue;
    flags.push({
      feature,
      warn: warnHits.slice(0, 2).map((w) => ({ section: w.section, text: w.text.slice(0, 140) })),
      ok: okHits.slice(0, 2).map((o) => ({ section: o.section, text: o.text.slice(0, 140) }))
    });
  }
  return flags;
}

const SUBJECT_ALIASES = [
  ['bird', /\bbirds?\b|\bgulls?\b/],
  ['gulls', /\bgulls?\b/],
  ['sky', /\bsky\b|\bskies\b/],
  ['horizon', /\bhorizon\b/],
  ['beam', /\bbeams?\b/],
  ['breast', /\bbreast\b|\bchest\b/],
  ['stem', /\bstems?\b|\btwig\b|\btwigs\b/],
  ['claws', /\bclaws?\b|\bfeet\b|\bfoot\b/],
  ['eyes', /\beyes?\b|\beyeline\b/],
  ['posts', /\bposts\b|\bpier\b/],
  ['water', /\bwater\b|\bsea\b/],
  ['edge', /\b(top|bottom|left|right)\s+edges?\b|\bcorners?\b/],
  ['moving bird', /\bmoving bird\b|\bblurred.{0,20}bird\b|\bdark bird\b/]
];

/** Subject keys: label (if any) + known aliases only — not every noun. */
function extractSubjects(label, text) {
  const subjects = new Set();
  const lab = String(label || '').trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (lab && !SUBJECT_STOP.has(lab)) {
    subjects.add(lab);
    // "Moving bird" → also bird
    if (/\bbird\b/.test(lab)) subjects.add('bird');
    if (/\bedge\b/.test(lab)) subjects.add('edge');
  }
  const blob = `${lab} ${text}`.toLowerCase();
  for (const [key, re] of SUBJECT_ALIASES) {
    if (re.test(blob)) subjects.add(key);
  }
  return [...subjects];
}

function findSubjectConflicts(data) {
  const { warn, ok } = textsByStatus(data);
  const warnBy = new Map();
  const okBy = new Map();
  for (const w of warn) {
    for (const s of extractSubjects(w.label, w.text)) {
      if (!warnBy.has(s)) warnBy.set(s, []);
      warnBy.get(s).push(w);
    }
  }
  for (const o of ok) {
    for (const s of extractSubjects(o.label, o.text)) {
      if (!okBy.has(s)) okBy.set(s, []);
      okBy.get(s).push(o);
    }
  }
  const flags = [];
  const seen = new Set();
  for (const [subject, warnHits] of warnBy.entries()) {
    const okHits = okBy.get(subject);
    if (!okHits?.length) continue;
    // Require a cross-section clash (step2 ↔ technique) to cut same-step noise.
    const pairs = [];
    for (const w of warnHits) {
      for (const o of okHits) {
        if (w.section !== o.section) pairs.push([w, o]);
      }
    }
    if (!pairs.length) continue;
    const canon = subject === 'moving bird' || subject === 'gulls' ? 'bird' : subject;
    // Need an explicit label on at least one side that maps to this subject
    // (cuts Route-mentions-posts vs technique-posts noise).
    const labeled = pairs.filter(([w, o]) => {
      const labs = extractSubjects(w.label, '').concat(extractSubjects(o.label, ''));
      return labs.includes(subject) || labs.includes(canon)
        || (canon === 'bird' && (labs.includes('moving bird') || labs.includes('bird') || labs.includes('gulls')));
    });
    if (!labeled.length) continue;
    const key = `subject_conflict:${canon}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [w0, o0] = labeled[0];
    flags.push({
      feature: 'subject_conflict',
      subject: canon,
      warn: [{ section: w0.section, label: w0.label || null, text: w0.text.slice(0, 140) }],
      ok: [{ section: o0.section, label: o0.label || null, text: o0.text.slice(0, 140) }]
    });
  }
  return flags;
}

function findConsistencyFlags(data) {
  const featureFlags = findFeatureFlags(data);
  const subjectFlags = findSubjectConflicts(data);
  // Drop subject_conflict if the same pair is already covered by a fixed feature
  // and the subject is sky/horizon/edge-ish — keep bird etc.
  return { flags: [...featureFlags, ...subjectFlags] };
}

function runConsistencyPass(data) {
  const repaired = repairStageBecauses(data);
  const { flags } = findConsistencyFlags(repaired.data);
  return {
    data: repaired.data,
    because_fixes: repaired.fixes,
    consistency_flags: flags
  };
}

module.exports = {
  FEATURE_KEYWORDS,
  repairStageBecauses,
  findConsistencyFlags,
  findSubjectConflicts,
  runConsistencyPass,
  rewriteBecause,
  distinctiveWarnTokens,
  extractSubjects,
  tokens,
  SUBJECT_STOP
};
