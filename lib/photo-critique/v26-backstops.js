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
  headlineDistinctive
};
