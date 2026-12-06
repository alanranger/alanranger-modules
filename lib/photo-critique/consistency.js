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
    // Both sides must be about sky / highlight area — not "no clip on gulls".
    warnNeed: /(sky|highlight|whites?).{0,40}(clip|clipped|blown|pure white|near-white|lost detail|featureless|detailless|without detail)|(clip|blown|featureless|pure white).{0,40}(sky|highlight)/i,
    okNeed: /(sky|highlight|whites?).{0,40}(no (meaningful )?clip|no clipped|hold|fine|suits the high-key|no clipping)|(no (meaningful )?clip|no clipped|suits the high-key).{0,40}(sky|highlight|whites?)/i
  },
  edges: {
    warnNeed: /(edge|corner).{0,40}(pull|compet|bright|cut|crowd|cramp|distraction)|bright.{0,20}(edge|corner)/i,
    okNeed: /(edge|corner).{0,40}(clean|fine|ok|comfortable|nothing cut|no slivers)|(clean|empty).{0,20}(edge|water)/i
  },
  sharpness: {
    warnNeed: /etched|crunchy|wiry|over-?sharpen|halo|haloes|over.?sharp/i,
    okNeed: /no heavy over-sharpen|no over-?sharpen|sharpness (is )?fine|not over-?sharpened|no haloes/i
  },
  colour_cast: {
    warnNeed: /cast|tint|magenta|green cast|wrong white balance|split-?tone/i,
    okNeed: /neutral|no (colour|color) (cast|tint)|white balance (is )?fine|clean neutral/i
  },
  horizon: {
    // Require a real problem — not the words inside "no tilt".
    warnNeed: /\btilted\b|\bcrooked\b|\bwonky\b|not level|horizon.{0,20}(off|slope)|(?<!no )\btilt\b(?! or bow)/i,
    okNeed: /\blevel\b|\bstraight\b|no (visible )?tilt|horizon (looks )?level/i
  },
  noise: {
    warnNeed: /noise|noisy|grainy|heavy grain/i,
    okNeed: /noise-?free|clean.{0,20}noise|no (visible )?noise/i
  }
};

const EDGE_DIRS = ['top', 'right', 'bottom', 'left'];

function edgeDirections(label, text) {
  const blob = `${label || ''} ${text || ''}`.toLowerCase();
  const found = new Set();
  for (const d of EDGE_DIRS) {
    if (new RegExp(`\\b${d}\\s*edges?\\b|edges?\\s*[–-]?\\s*${d}\\b|\\b${d}\\b.{0,12}\\bedge`).test(blob)) {
      found.add(d);
    }
  }
  return found;
}

/** Halo / sharpening "corners clean" lines are not composition-edge OK claims. */
function isSharpeningEdgeTalk(text) {
  return /halo|haloes|crunch|sharpen|over-?sharp|wiry|etched/i.test(String(text || ''));
}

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
    let warnHits = warn.filter((w) => rules.warnNeed.test(`${w.label} ${w.text}`));
    let okHits = ok.filter((o) => rules.okNeed.test(`${o.label} ${o.text}`));
    if (feature === 'edges') {
      // Same edge only (top≠right). Skip sharpening "corners clean" as OK.
      okHits = okHits.filter((o) => !isSharpeningEdgeTalk(o.text));
      const pairs = [];
      for (const w of warnHits) {
        const wDirs = edgeDirections(w.label, w.text);
        if (!wDirs.size) continue;
        for (const o of okHits) {
          const oDirs = edgeDirections(o.label, o.text);
          for (const d of wDirs) {
            if (oDirs.has(d)) {
              pairs.push({ w, o, edge: d });
              break;
            }
          }
        }
      }
      if (!pairs.length) continue;
      flags.push({
        feature,
        edge: pairs[0].edge,
        warn: pairs.slice(0, 2).map((p) => ({ section: p.w.section, text: p.w.text.slice(0, 140) })),
        ok: pairs.slice(0, 2).map((p) => ({ section: p.o.section, text: p.o.text.slice(0, 140) }))
      });
      continue;
    }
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
  ['moving bird', /\bmoving bird\b|\bblurred.{0,20}bird\b|\bdark bird\b/]
];

/** Subject keys: label (if any) + known aliases only — not every noun.
 *  Composition edge labels are NOT subjects (use FEATURE edges with same-edge match). */
function extractSubjects(label, text) {
  const subjects = new Set();
  const lab = String(label || '').trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (lab && !SUBJECT_STOP.has(lab) && !/\bedge\b/.test(lab)) {
    subjects.add(lab);
    if (/\bbird\b/.test(lab)) subjects.add('bird');
  }
  const blob = `${lab} ${text}`.toLowerCase();
  for (const [key, re] of SUBJECT_ALIASES) {
    if (re.test(blob)) subjects.add(key);
  }
  return [...subjects];
}

const PROBLEM_WORDS = /\b(pull|compet|bright|brighter|blown|clip|lost|tilted|crowd|cramp|distract|overlap|tangle|ghost|blur|noise|cast|halo|crunch|cut.?off|wonky|crooked|weak|fight|escape|featureless|detailless)\b|without detail|pure white|near-white|(?<!\bno\s)\btilt\b/i;
const POSITIVE_ONLY = /\b(level|straight|clean|fine|clear|comfortable|suits|supports|holds|quiet|empty|no tilt|no bow|nothing cut)\b/i;

function looksPositiveWarn(text) {
  const t = String(text || '');
  if (!t.trim()) return false;
  if (PROBLEM_WORDS.test(t)) return false;
  return POSITIVE_ONLY.test(t);
}

function findStatusMismatches(data) {
  const flags = [];
  for (const p of data.step2?.points || []) {
    if (p?.status !== 'warn') continue;
    if (!looksPositiveWarn(p.text)) continue;
    flags.push({
      feature: 'status_mismatch',
      section: 'step2',
      label: p.label || null,
      status: 'warn',
      text: String(p.text || '').slice(0, 160)
    });
  }
  return flags;
}

function findEditConflicts(data) {
  const edits = Array.isArray(data.edits) ? data.edits : [];
  if (!edits.length) return [];
  const okBits = [];
  for (const l of data.technique_lines || []) {
    if (l?.status === 'ok' && l.text) okBits.push({ section: 'technique', text: l.text });
  }
  for (const p of data.step2?.points || []) {
    if (p?.status === 'ok' && p.text) okBits.push({ section: 'step2', text: p.text });
  }
  if (!okBits.length) return [];
  const flags = [];
  for (const edit of edits) {
    const e = String(edit || '');
    if (!e.trim()) continue;
    // Edit that tames/pulls whites/sky while technique says sky/highlights are fine.
    const tamesSky = /pull|tame|bring down|reduce|darken|recover/.test(e.toLowerCase())
      && /white|sky|highlight|blown|clip/.test(e.toLowerCase());
    if (!tamesSky) continue;
    const okSky = okBits.filter((o) =>
      /sky|highlight|white|high-key|clipping/i.test(o.text)
      && /fine|suits|hold|no (meaningful )?clip|no clipped|clean/i.test(o.text)
    );
    if (!okSky.length) continue;
    flags.push({
      feature: 'edit_conflict',
      edit: e.slice(0, 160),
      ok: okSky.slice(0, 2).map((o) => ({ section: o.section, text: o.text.slice(0, 140) }))
    });
  }
  return flags;
}

function findSubjectConflicts(data) {
  const { warn, ok } = textsByStatus(data);
  const warnBy = new Map();
  const okBy = new Map();
  for (const w of warn) {
    // Positive "warn" text (e.g. "level and straight") is a status issue, not a subject clash.
    if (looksPositiveWarn(w.text)) continue;
    if (w.section === 'technique' && isSharpeningEdgeTalk(w.text)) continue;
    for (const s of extractSubjects(w.label, w.text)) {
      if (!warnBy.has(s)) warnBy.set(s, []);
      warnBy.get(s).push(w);
    }
  }
  for (const o of ok) {
    // Technique "corners clean, no haloes" is sharpening — not a composition subject.
    if (o.section === 'technique' && isSharpeningEdgeTalk(o.text)) continue;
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
  const statusFlags = findStatusMismatches(data);
  const editFlags = findEditConflicts(data);
  return { flags: [...featureFlags, ...subjectFlags, ...statusFlags, ...editFlags] };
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
  findStatusMismatches,
  findEditConflicts,
  runConsistencyPass,
  rewriteBecause,
  distinctiveWarnTokens,
  extractSubjects,
  tokens,
  SUBJECT_STOP,
  looksPositiveWarn,
  edgeDirections
};
