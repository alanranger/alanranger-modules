/**
 * v2.6 post-model backstops: long-exposure movement blur is not a Technique
 * fault, and Step 5 must open with a Main issue edit for the Step 4 headline.
 */
const { tokens, phrases, rewriteBecause } = require('./consistency');

const MOVEMENT_BLUR_RE =
  /\b(movement|motion)[\s-]*blur|\bghost(?:ed|ing)?\b|moved during (the )?exposure|blurred into a smudge|blurred (dark )?smudge|is a blurred smudge/i;

const LONG_EXPOSURE_RE =
  /\blong[\s-]+expos|\bling expos|smoothed (?:water|sea|surface)|silk(?:y)? (?:water|sea)|during the (long )?exposure|consistent with long exposure|sea smoothed/i;

const INTENTION_SHARP_RE =
  /\bsharp (?:eye|bird|gull|subject)\b|\b(?:bird|gull|subject).{0,24}\bsharp\b|\bcrisp (?:bird|eye|gull|subject)\b|\bneeds? (?:the )?(?:bird|gull|subject).{0,20}sharp\b/i;

function lineBlob(line) {
  return `${line?.text || ''} ${line?.detail || ''}`;
}

function critiqueBlob(data, intention, measurements) {
  const parts = [intention, JSON.stringify(measurements || {})];
  for (const line of data.technique_lines || []) parts.push(lineBlob(line));
  for (const n of [1, 2, 3, 4]) {
    const step = data[`step${n}`];
    if (step) parts.push(step.body, step.headline, step.detail);
  }
  for (const p of data.step2?.points || []) parts.push(p.label, p.text);
  parts.push(data.title, data.photo_description, data.next_time_habit);
  return parts.filter(Boolean).join(' ');
}

function isMovementBlurLine(line) {
  return MOVEMENT_BLUR_RE.test(lineBlob(line));
}

function showsLongExposure(data, intention, measurements) {
  return LONG_EXPOSURE_RE.test(critiqueBlob(data, intention, measurements));
}

function intentionWantsSubjectSharp(intention) {
  return INTENTION_SHARP_RE.test(String(intention || ''));
}

/**
 * If a technique warn is movement/motion blur/ghosting, the critique shows a
 * long exposure, and the intention does not need that subject sharp → unknown.
 * Does not change Step 2 points.
 */
function softenMovementBlur(data, { intention, measurements } = {}) {
  const lines = data?.technique_lines || [];
  if (!lines.length) return { data, fixes: [] };
  if (!showsLongExposure(data, intention, measurements)) return { data, fixes: [] };
  if (intentionWantsSubjectSharp(intention)) return { data, fixes: [] };

  const fixes = [];
  const next = lines.map((line, i) => {
    if (!line || line.status !== 'warn' || !isMovementBlurLine(line)) return line;
    fixes.push({
      type: 'movement_blur_softened',
      index: i,
      from: 'warn',
      to: 'unknown',
      text: line.text
    });
    return { ...line, status: 'unknown' };
  });
  if (!fixes.length) return { data, fixes };
  let nextData = { ...data, technique_lines: next };
  const tech = nextData.stage_verdicts?.technique;
  if (tech) {
    const oks = next.filter((l) => l && l.status === 'ok').slice(0, 2);
    const rewritten = rewriteBecause(oks);
    if (rewritten) {
      nextData = {
        ...nextData,
        stage_verdicts: {
          ...nextData.stage_verdicts,
          technique: { ...tech, because: rewritten }
        }
      };
    }
  }
  return { data: nextData, fixes };
}

/** Generic / method words — this check only; not used by becauseCitesDistinctive. */
const EDIT_CHECK_STOP = new Set([
  'bring', 'square', 'highlight', 'highlights', 'recovery', 'small', 'local',
  'brush', 'dodge', 'slightly', 'upper', 'lower', 'edge', 'edges', 'exposure',
  'top', 'bottom', 'left', 'right', 'issue', 'main', 'over', 'then'
]);

const CROP_ISSUE_RE =
  /\b(cramp(?:ed)?|squeez(?:e|ed)|re-?frame|breathing space|square format)\b|\bcrop\b/i;
const CROP_FIX_RE =
  /\b(crop|re-?frame|square format|step(?:ping)? back)\b|extend\w* .{0,48}(canvas|background)|real fix.{0,40}camera/i;
const TONAL_ISSUE_RE =
  /\b(bright(?:est|ness)?|dark(?:est)?|outshine|highlight|tonal|tone|haze|smear(?:ed)?|featureless|blown|clip(?:ped)?)\b/i;
const TONAL_FIX_RE =
  /\b(brush|graduated|radial|exposure|highlights?|whites?|dehaze|clarity|contrast|dodge|lift|darken(?:ing)?)\b/i;

function splitHyphen(text) {
  return String(text || '').replace(/-/g, ' ');
}

function headlineDistinctive(headline) {
  const blob = splitHyphen(headline);
  const out = new Set();
  for (const tok of [...tokens(blob), ...phrases(blob)]) {
    if (!EDIT_CHECK_STOP.has(tok)) out.add(tok);
  }
  return out;
}

function hasWholePhrase(blob, phrase) {
  const bits = phrase.split(/\s+/).filter(Boolean);
  if (bits.length < 2) return false;
  const exact = new RegExp(`\\b${bits.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}\\b`);
  if (exact.test(blob)) return true;
  return bits.every((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(blob));
}

/** Whole words only; ≥2 tokens or one 2-word headline phrase. */
function editCitesHeadline(edit, distinctive) {
  const blob = splitHyphen(edit).toLowerCase();
  const editToks = new Set(tokens(blob).filter((t) => !EDIT_CHECK_STOP.has(t)));
  let tokHits = 0;
  for (const d of distinctive) {
    if (d.includes(' ')) {
      if (hasWholePhrase(blob, d)) return true;
      continue;
    }
    if (editToks.has(d)) tokHits += 1;
  }
  return tokHits >= 2;
}

function editFitsIssueType(data, edit) {
  const head = String(data?.step4?.headline || '');
  const kind = String(data?.diagnosis_type || '');
  if (CROP_ISSUE_RE.test(`${head} ${kind}`)) return CROP_FIX_RE.test(edit);
  if (TONAL_ISSUE_RE.test(head) || /^(competition|imbalance|confusion)$/i.test(kind)) {
    return TONAL_FIX_RE.test(edit);
  }
  return true;
}

function sourceBlob(s) {
  return `${s.label || ''} ${s.text || ''}`;
}

function excludeBag(sources) {
  const bag = new Set();
  for (const s of sources) {
    for (const tok of [...tokens(sourceBlob(s)), ...phrases(sourceBlob(s))]) bag.add(tok);
  }
  return bag;
}

function distinctiveOf(source, exclude) {
  const out = new Set();
  for (const tok of [...tokens(sourceBlob(source)), ...phrases(sourceBlob(source))]) {
    if (!exclude.has(tok)) out.add(tok);
  }
  const label = String(source.label || '').trim().toLowerCase();
  if (label) out.add(label);
  return out;
}

function citesStep4(item, data) {
  const headline = inspectMatch(item, { label: '', text: data?.step4?.headline || '' }, new Set());
  if (headline.tokenHits >= 3) return true;
  const body = inspectMatch(item, { label: '', text: data?.step4?.body || '' }, new Set());
  return body.tokenHits >= 4;
}

function inspectMatch(item, source, exclude) {
  const d = distinctiveOf(source, exclude);
  const blob = String(item || '').toLowerCase();
  const itemSet = new Set([...tokens(blob), ...phrases(blob)]);
  const label = String(source.label || '').trim().toLowerCase();
  let tokenHits = 0;
  for (const tok of d) {
    if (!tok.includes(' ') && itemSet.has(tok)) tokenHits += 1;
  }
  const labelPhrase = Boolean(label) && label.includes(' ') && blob.includes(label);
  const labelToks = tokens(label);
  const labelCited = Boolean(label) && (
    labelPhrase || (labelToks.length > 0 && labelToks.every((t) => itemSet.has(t)))
  );
  return { tokenHits, labelPhrase, labelCited, hasLabel: Boolean(label), source };
}

function isStrong(info, needLabel) {
  if (!info) return false;
  if (info.labelPhrase) return true;
  if (info.tokenHits < 3) return false;
  if (!info.hasLabel) return info.tokenHits >= 4;
  if (needLabel && !info.labelCited) return false;
  return true;
}

function matchScore(info, needLabel) {
  if (!isStrong(info, needLabel)) return 0;
  if (info.labelPhrase) return 100 + info.tokenHits;
  return info.tokenHits;
}

function bestMatch(item, sources, exclude, needLabel) {
  let best = null;
  let bestScore = 0;
  for (const s of sources) {
    const info = inspectMatch(item, s, exclude);
    const score = matchScore(info, needLabel);
    if (score > bestScore) {
      bestScore = score;
      best = info;
    }
  }
  return best;
}

function bestLoose(item, sources, exclude) {
  let best = null;
  for (const s of sources) {
    const info = inspectMatch(item, s, exclude);
    if (info.tokenHits < 3 && !info.labelPhrase) continue;
    if (!best || info.tokenHits > best.tokenHits) best = info;
  }
  return best;
}

function okSources(data) {
  const out = [];
  for (const p of data?.step2?.points || []) {
    if (p && p.status === 'ok') out.push({ section: 'step2', label: p.label, text: p.text });
  }
  for (const p of data?.step3?.points || []) {
    if (p && p.status !== 'warn') out.push({ section: 'step3', label: p.label, text: p.text });
  }
  for (const l of data?.technique_lines || []) {
    if (l && l.status === 'ok') out.push({ section: 'technique', label: '', text: l.text });
  }
  return out;
}

function warnSources(data) {
  const out = [];
  for (const p of data?.step2?.points || []) {
    if (p && p.status === 'warn') out.push({ section: 'step2', label: p.label, text: p.text });
  }
  for (const p of data?.step3?.points || []) {
    if (p && p.status === 'warn') out.push({ section: 'step3', label: p.label, text: p.text });
  }
  for (const l of data?.technique_lines || []) {
    if (l && l.status === 'warn') out.push({ section: 'technique', label: '', text: l.text });
  }
  const headline = String(data?.step4?.headline || '').trim();
  const body = String(data?.step4?.body || '').trim();
  if (headline || body) {
    out.push({ section: 'step4', label: 'Main issue', text: `${headline} ${body}`.trim() });
  }
  return out;
}

function sideFlag(feature, list, item, against) {
  const src = {
    section: against.section,
    label: against.label || null,
    text: String(against.text || '').slice(0, 140)
  };
  const cmp = { section: 'comparison', text: String(item || '').slice(0, 140) };
  if (list === 'still_holding') {
    return { feature, list, warn: [cmp], ok: [src] };
  }
  return { feature, list, warn: [src], ok: [cmp] };
}

function contradictionFlag(removed) {
  return sideFlag('comparison_contradiction', removed.list, removed.text, removed.against);
}

function uncertainFlag(item, list, against) {
  return sideFlag('comparison_contradiction_uncertain', list, item, against);
}

/** Drop comparison bullets that contradict ✓ / ! in the full-resolution critique. */
function removeComparisonContradictions(data) {
  const cmp = data?.comparison;
  if (!cmp) return { data, removed: [], flags: [] };
  const ok = okSources(data);
  const warn = warnSources(data);
  const warnBag = excludeBag(warn);
  const okBag = excludeBag(ok);
  const warnNotHeadline = warn.filter((s) => s.section !== 'step4');
  const removed = [];
  const flags = [];
  const still = [];
  for (const item of cmp.still_holding || []) {
    if (citesStep4(item, data)) {
      still.push(item);
      continue;
    }
    const okHit = bestMatch(item, ok, warnBag, true);
    const warnHit = bestMatch(item, warn, okBag, false);
    if (warnHit && (!okHit || warnHit.tokenHits >= okHit.tokenHits)) {
      still.push(item);
      continue;
    }
    if (okHit) {
      removed.push({ list: 'still_holding', text: item, against: okHit.source });
      continue;
    }
    still.push(item);
    const looseOk = bestLoose(item, ok, warnBag);
    if (looseOk && !bestLoose(item, warn, okBag)) {
      flags.push(uncertainFlag(item, 'still_holding', looseOk.source));
    }
  }
  const improved = [];
  for (const item of cmp.improved || []) {
    const warnHit = bestMatch(item, warnNotHeadline, okBag, false);
    const okHit = bestMatch(item, ok, warnBag, true);
    if (okHit && (!warnHit || okHit.tokenHits >= warnHit.tokenHits)) {
      improved.push(item);
      continue;
    }
    if (warnHit) {
      removed.push({ list: 'improved', text: item, against: warnHit.source });
      continue;
    }
    improved.push(item);
    const looseWarn = bestLoose(item, warnNotHeadline, okBag);
    if (looseWarn) {
      flags.push(uncertainFlag(item, 'improved', looseWarn.source));
    }
  }
  flags.push(...removed.map(contradictionFlag));
  if (!removed.length && !flags.length) return { data, removed, flags };
  return {
    data: { ...data, comparison: { ...cmp, still_holding: still, improved } },
    removed,
    flags
  };
}

const JA_IDS = ['purpose_feeling', 'attention_structure', 'relationships', 'review_refinement'];

function hasBangFinding(data) {
  const pts = data?.step2?.points || [];
  if (pts.some((p) => p && p.status === 'warn')) return true;
  const lines = data?.technique_lines || [];
  return lines.some((l) => l && (l.status === 'warn' || l.status === '!'));
}

function clipHeadline(text) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return words.slice(0, 25).join(' ');
}

function strongestBang(data) {
  const pt = (data?.step2?.points || []).find((p) => p && p.status === 'warn');
  if (pt) return { text: String(pt.text || pt.label || ''), stage: 'see', area: 'attention_structure' };
  const line = (data?.technique_lines || []).find((l) => l && (l.status === 'warn' || l.status === '!'));
  if (line) return { text: String(line.text || ''), stage: 'technique', area: 'review_refinement' };
  return null;
}

function demoteMainAreas(ja) {
  const out = { ...(ja || {}) };
  for (const id of JA_IDS) {
    if (out[id] && out[id].status === 'main_issue') out[id] = { ...out[id], status: 'fine' };
  }
  return out;
}

/** Make no_main_issue=false have one main_issue area, a stage, and a real headline. */
function repairMainIssueShape(data) {
  if (!data || data.step4?.no_main_issue) return { data, repaired: false };
  const ja = { ...(data.judgement_areas || {}) };
  const mains = JA_IDS.filter((id) => ja[id] && ja[id].status === 'main_issue');
  const headlineNow = String(data.step4?.headline || '');
  const stageNow = data.main_issue_stage;
  const shapeOk = mains.length === 1 && stageNow && stageNow !== 'none'
    && headlineNow && !/^no main issue/i.test(headlineNow);
  if (shapeOk) return { data, repaired: false };
  const bang = strongestBang(data);
  const keepId = (bang && ja[bang.area] && bang.area)
    || mains[0]
    || JA_IDS.find((id) => ja[id]);
  if (keepId && ja[keepId]) {
    for (const id of JA_IDS) {
      if (!ja[id]) continue;
      if (id === keepId) ja[id] = { ...ja[id], status: 'main_issue' };
      else if (ja[id].status === 'main_issue') ja[id] = { ...ja[id], status: 'room_to_improve' };
    }
  }
  const headline = clipHeadline(bang?.text || headlineNow.replace(/^no main issue:\s*/i, ''))
    || 'The strongest marked problem needs attention.';
  const stage = (bang && bang.stage) || (stageNow && stageNow !== 'none' ? stageNow : 'see');
  return {
    data: {
      ...data,
      judgement_areas: ja,
      main_issue_stage: stage,
      step4: { ...(data.step4 || {}), no_main_issue: false, headline }
    },
    repaired: true
  };
}

function ensureMainIssueEdit(data) {
  if (!data || data.step4?.no_main_issue) return { data, repaired: false };
  const edits = Array.isArray(data.edits) ? [...data.edits] : [];
  if (edits[0] && /^main issue:/i.test(String(edits[0]))) return { data, repaired: false };
  const body = String(edits[0] || data.step4?.headline || 'Fix the main issue.')
    .replace(/^(main issue:|refinement:)\s*/i, '');
  edits[0] = `Main issue: ${body}`;
  return { data: { ...data, edits: edits.slice(0, 4) }, repaired: true };
}

/**
 * v2.9: no_main_issue is only allowed with no Step 2 / Technique "!".
 * A real problem forces the main-issue path and fills the missing main issue.
 */
function applyNoMainIssue(data) {
  if (!data?.step4?.no_main_issue) {
    const shape = repairMainIssueShape(data);
    return {
      data: shape.data,
      noMainIssue: false,
      forcedMain: false,
      repairedLocally: shape.repaired
    };
  }
  if (hasBangFinding(data)) {
    const flipped = { ...data, step4: { ...data.step4, no_main_issue: false } };
    const shape = repairMainIssueShape(flipped);
    return {
      data: shape.data,
      noMainIssue: false,
      forcedMain: true,
      repairedLocally: true
    };
  }
  const step4 = { ...data.step4, no_main_issue: true, headline: 'No main issue: refinements only' };
  const edits = Array.isArray(data.edits) ? [...data.edits] : [];
  if (edits[0] && !/^refinement:/i.test(edits[0])) {
    edits[0] = `Refinement: ${String(edits[0]).replace(/^main issue:\s*/i, '')}`;
  }
  return {
    data: {
      ...data,
      step4,
      main_issue_stage: 'none',
      edits,
      judgement_areas: demoteMainAreas(data.judgement_areas)
    },
    noMainIssue: true,
    forcedMain: false,
    repairedLocally: false
  };
}

/** edits[0] starts "Main issue:", cites the headline, and fits the issue type. */
function mainIssueEditOk(data) {
  const first = String((data?.edits || [])[0] || '').trim();
  if (!/^main issue:/i.test(first)) return false;
  const distinctive = headlineDistinctive(data?.step4?.headline);
  if (!distinctive.size) return false;
  if (!editCitesHeadline(first, distinctive)) return false;
  return editFitsIssueType(data, first);
}

module.exports = {
  MOVEMENT_BLUR_RE,
  LONG_EXPOSURE_RE,
  INTENTION_SHARP_RE,
  isMovementBlurLine,
  softenMovementBlur,
  mainIssueEditOk,
  applyNoMainIssue,
  repairMainIssueShape,
  demoteMainAreas,
  ensureMainIssueEdit,
  hasBangFinding,
  headlineDistinctive,
  removeComparisonContradictions
};
