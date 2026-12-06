/**
 * Post-critique checks: verdict "because" must name a warn cause (distinctive words);
 * admin consistency flags need same subject + same aspect + opposite judgement.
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
    if (new RegExp(`\\b${d}\\s*edges?\\b|edges?\\s*[–-]?\\s*${d}\\b|\\b${d}\\b.{0,12}\\bedge|\\b${d}-right\\b|\\b${d}-left\\b|\\b${d} right\\b|\\b${d} left\\b|\\b${d}-?right\\b|\\b${d}-?left\\b`).test(blob)) {
      found.add(d);
    }
  }
  // Corner / side shorthand: "top-right", "leftmost", "right-hand"
  if (/\btop[- ]?right\b|\bright[- ]?top\b/.test(blob)) { found.add('top'); found.add('right'); }
  if (/\btop[- ]?left\b|\bleft[- ]?top\b/.test(blob)) { found.add('top'); found.add('left'); }
  if (/\bbottom[- ]?right\b/.test(blob)) { found.add('bottom'); found.add('right'); }
  if (/\bbottom[- ]?left\b/.test(blob)) { found.add('bottom'); found.add('left'); }
  if (/\bleftmost\b|\bleft[- ]hand\b|\bleft edge\b/.test(blob)) found.add('left');
  if (/\brightmost\b|\bright[- ]hand\b|\bright edge\b/.test(blob)) found.add('right');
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

/**
 * Aspect families — a real clash needs the same subject AND the same aspect,
 * judged in opposite directions (warn vs ok / edit vs ok).
 * `warnNeed` / `okNeed` (optional) require direction-specific evidence so
 * "horizon is level but too crisp" does not share the level aspect with
 * "horizon level" ✓.
 */
const ASPECT_RULES = [
  {
    name: 'sharpness',
    any: /\b(sharp|sharper|blur|blurred|soft|softer|focus|crisp|etched|crunchy|wiry|over-?sharpen|halo|haloes)\b/i
  },
  {
    name: 'brightness',
    any: /\b(bright(?:ness|er)?|dark|darker|darken|lift|exposure|clip|clipped|clipping|blown|highlight|whites?|blacks?|featureless|detailless|pure white|near-white|without detail)\b/i
  },
  {
    name: 'contrast',
    any: /\b(contrast|contrasty|separat\w*|merge|merges|merging|blend|lost against|stands? clear|most solid|pale against|easy to miss|crisp,? clearly visible|hard (horizon )?line)\b/i
  },
  {
    name: 'position',
    any: /\b(edge|corner|crop|cut|cuts|crowd|cramp|slivers?|fragments?|placement|well inside)\b/i
  },
  {
    name: 'level',
    any: /\b(level|tilt|tilted|straight|crooked|wonky|horizon)\b/i,
    warnNeed: /\b(tilted|crooked|wonky|not level|off level|slope|sloping horizon)\b/i,
    okNeed: /\b(level|straight|no (visible )?tilt)\b/i
  },
  {
    name: 'clutter',
    any: /\b(distract\w*|clutter|compet\w*|pulls? the eye|drifts?|nothing to stop|overlap|overlaps|tangle|ghost)\b/i
  },
  {
    name: 'colour',
    any: /\b(cast|tint|colour|color|magenta|white balance|split-?tone)\b/i
  }
];

/** Broad problem wording — a warn with ANY of these is a real problem, not a status_mismatch. */
const PROBLEM_WORDS = /\b(pull|pulls|pulling|compet\w*|bright|brighter|blown|clip|clipped|clipping|lost|tilted|crowd|crowds|cramp|distract\w*|overlap|overlaps|tangle|ghost|blur|blurred|soft|softer|noise|cast|halo|crunch|cut.?off|cuts?\b|wonky|crooked|weak|fight|escape|featureless|detailless|drift|drifts|drifting|merge|merges|merging|competes|nothing to stop|too bright|too dark|harder to read|easy to miss)\b|without detail|pure white|near-white|(?<!\bno\s)\btilt\b/i;
const POSITIVE_ONLY = /\b(level|straight|clean|fine|clear|comfortable|suits|supports|holds|quiet|empty|no tilt|no bow|nothing cut)\b/i;

/** @param {'warn'|'ok'|'edit'} [side] */
function extractAspects(text, side = 'edit') {
  // "edge to edge" is a horizon phrase, not a composition-edge aspect.
  const t = String(text || '').replace(/\bedge\s+to\s+edge\b/gi, 'side to side');
  const out = new Set();
  for (const rule of ASPECT_RULES) {
    if (!rule.any.test(t)) continue;
    if (side === 'warn' && rule.warnNeed && !rule.warnNeed.test(t)) continue;
    if (side === 'ok' && rule.okNeed && !rule.okNeed.test(t)) continue;
    out.add(rule.name);
  }
  return out;
}

function sharedAspects(a, b) {
  const out = [];
  for (const x of a) {
    if (b.has(x)) out.push(x);
  }
  return out;
}

function canonSubject(s) {
  if (s === 'moving bird' || s === 'gulls') return 'bird';
  return s;
}

function sharedSubjects(aList, bList) {
  const b = new Set(bList.map(canonSubject));
  return [...new Set(aList.map(canonSubject))].filter((s) => b.has(s));
}

/** True when a warn line reads like praise (no problem wording + positive cues). */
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
    // Only flag when the warn text has no problem wording at all.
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
    if (l?.status === 'ok' && l.text) okBits.push({ section: 'technique', text: l.text, label: '' });
  }
  for (const p of data.step2?.points || []) {
    if (p?.status === 'ok' && p.text) okBits.push({ section: 'step2', text: p.text, label: p.label || '' });
  }
  if (!okBits.length) return [];
  const flags = [];
  const seen = new Set();
  for (const edit of edits) {
    const e = String(edit || '');
    if (!e.trim()) continue;
    // Edit must be changing something (tame / fix language).
    if (!/\b(pull|tame|bring down|reduce|darken|recover|lift|ease|fix|crop|sharpen|soften|warm|cool)\b/i.test(e)) continue;
    const eAspects = extractAspects(e, 'edit');
    const eSubjects = extractSubjects('', e);
    if (!eAspects.size) continue;
    const okHits = okBits.filter((o) => {
      const oAspects = extractAspects(`${o.label} ${o.text}`, 'ok');
      const aspects = sharedAspects(eAspects, oAspects);
      // Keyword edit clashes are only reliable for brightness/clipping.
      // Other aspects (sharpness, position) need a model check — do not guess.
      if (!aspects.includes('brightness')) return false;
      const subjects = sharedSubjects(eSubjects, extractSubjects(o.label, o.text));
      const affirmsBright = /(fine|hold|suits|no (meaningful )?clip|no clipped)\b/i.test(o.text)
        || /(sky|highlight|whites?).{0,40}(fine|hold|suits|no (meaningful )?clip)/i.test(o.text);
      if (!affirmsBright) return false;
      return subjects.length > 0 || /sky|highlight/i.test(e);
    });
    if (!okHits.length) continue;
    const key = `edit:${e.slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    flags.push({
      feature: 'edit_conflict',
      edit: e.slice(0, 160),
      ok: okHits.slice(0, 2).map((o) => ({ section: o.section, text: o.text.slice(0, 140) })),
      warn: [{ section: 'edit', text: e.slice(0, 140) }]
    });
  }
  return flags;
}

function findSubjectConflicts(data) {
  const { warn, ok } = textsByStatus(data);
  const flags = [];
  const seenPair = new Set();
  for (const w of warn) {
    if (looksPositiveWarn(w.text)) continue;
    if (w.section === 'technique' && isSharpeningEdgeTalk(w.text)) continue;
    const wSubjects = extractSubjects(w.label, w.text).map(canonSubject);
    const wAspects = extractAspects(`${w.label} ${w.text}`, 'warn');
    if (!wSubjects.length || !wAspects.size) continue;
    for (const o of ok) {
      if (w.section === o.section) continue;
      if (o.section === 'technique' && isSharpeningEdgeTalk(o.text)) continue;
      const subjects = sharedSubjects(wSubjects, extractSubjects(o.label, o.text));
      if (!subjects.length) continue;
      const aspects = sharedAspects(wAspects, extractAspects(`${o.label} ${o.text}`, 'ok'));
      if (!aspects.length) continue;
      if (aspects.length === 1 && aspects[0] === 'position') {
        const wDirs = edgeDirections(w.label, w.text);
        const oDirs = edgeDirections(o.label, o.text);
        if (wDirs.size && oDirs.size) {
          let same = false;
          for (const d of wDirs) {
            if (oDirs.has(d)) same = true;
          }
          if (!same) continue;
        }
      }
      // Prefer an explicit label on at least one side for this subject.
      const labs = extractSubjects(w.label, '').concat(extractSubjects(o.label, '')).map(canonSubject);
      const labeled = subjects.some((s) => labs.includes(s));
      if (!labeled && !subjects.includes('horizon') && !subjects.includes('sky')) continue;
      const pairKey = `${w.text.slice(0, 80)}||${o.text.slice(0, 80)}`;
      if (seenPair.has(pairKey)) continue;
      seenPair.add(pairKey);
      flags.push({
        feature: 'subject_conflict',
        subject: subjects[0],
        aspect: aspects[0],
        warn: [{ section: w.section, label: w.label || null, text: w.text.slice(0, 140) }],
        ok: [{ section: o.section, label: o.label || null, text: o.text.slice(0, 140) }]
      });
    }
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
  ASPECT_RULES,
  PROBLEM_WORDS,
  repairStageBecauses,
  findConsistencyFlags,
  findSubjectConflicts,
  findStatusMismatches,
  findEditConflicts,
  runConsistencyPass,
  rewriteBecause,
  distinctiveWarnTokens,
  extractSubjects,
  extractAspects,
  tokens,
  SUBJECT_STOP,
  looksPositiveWarn,
  edgeDirections
};
