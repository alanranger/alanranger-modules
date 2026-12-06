/**
 * v2.6 post-model backstops: long-exposure movement blur is not a Technique
 * fault, and Step 5 must open with a Main issue edit for the Step 4 headline.
 */
const { tokens, phrases, becauseCitesDistinctive, rewriteBecause } = require('./consistency');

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

function headlineDistinctive(headline) {
  return new Set([...tokens(headline), ...phrases(headline)]);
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

function itemCitesDistinctive(item, distinctive) {
  const blob = String(item || '').toLowerCase();
  const itemSet = new Set([...tokens(blob), ...phrases(blob)]);
  let hits = 0;
  for (const d of distinctive) {
    if (d.includes(' ')) {
      if (blob.includes(d)) return true;
    } else if (itemSet.has(d)) {
      hits += 1;
      if (hits >= 2) return true;
    }
  }
  return false;
}

function firstHit(item, sources, exclude) {
  for (const s of sources) {
    const d = distinctiveOf(s, exclude);
    if (d.size && itemCitesDistinctive(item, d)) return s;
  }
  return null;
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
  return out;
}

function contradictionFlag(removed) {
  const against = {
    section: removed.against.section,
    label: removed.against.label || null,
    text: String(removed.against.text || '').slice(0, 140)
  };
  const cmp = { section: 'comparison', text: String(removed.text || '').slice(0, 140) };
  if (removed.list === 'still_holding') {
    return { feature: 'comparison_contradiction', list: 'still_holding', warn: [cmp], ok: [against] };
  }
  return { feature: 'comparison_contradiction', list: 'improved', warn: [against], ok: [cmp] };
}

/** Drop comparison bullets that contradict ✓ / ! in the full-resolution critique. */
function removeComparisonContradictions(data) {
  const cmp = data?.comparison;
  if (!cmp) return { data, removed: [], flags: [] };
  const ok = okSources(data);
  const warn = warnSources(data);
  const warnBag = excludeBag(warn);
  const okBag = excludeBag(ok);
  const removed = [];
  const still = [];
  for (const item of cmp.still_holding || []) {
    const hit = firstHit(item, ok, warnBag);
    if (hit) removed.push({ list: 'still_holding', text: item, against: hit });
    else still.push(item);
  }
  const improved = [];
  for (const item of cmp.improved || []) {
    const hit = firstHit(item, warn, okBag);
    if (hit) removed.push({ list: 'improved', text: item, against: hit });
    else improved.push(item);
  }
  if (!removed.length) return { data, removed, flags: [] };
  return {
    data: { ...data, comparison: { ...cmp, still_holding: still, improved } },
    removed,
    flags: removed.map(contradictionFlag)
  };
}

/** edits[0] starts "Main issue:" and shares distinctive words with step4.headline. */
function mainIssueEditOk(data) {
  const first = String((data?.edits || [])[0] || '').trim();
  if (!/^main issue:/i.test(first)) return false;
  const distinctive = headlineDistinctive(data?.step4?.headline);
  if (!distinctive.size) return false;
  return becauseCitesDistinctive(first, distinctive);
}

module.exports = {
  MOVEMENT_BLUR_RE,
  LONG_EXPOSURE_RE,
  INTENTION_SHARP_RE,
  isMovementBlurLine,
  softenMovementBlur,
  mainIssueEditOk,
  headlineDistinctive,
  removeComparisonContradictions
};
