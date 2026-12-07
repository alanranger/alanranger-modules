/**
 * Admin flag when a re-edit reverses earlier keep / fixed advice on the same subject.
 */

const { extractSubjects, extractAspects, SUBJECT_STOP } = require('./consistency');

const FIXED_STATUS = new Set(['fixed', 'largely_fixed']);
const LOCAL_SUBJECTS = [
  ['bush', /\bbush(?:es)?\b/],
  ['grass', /\bgrass(?:es)?\b/],
  ['tree', /\btrees?\b/]
];
const BRIGHT_UP = /\b(lift|brighten|brighter|lighter|raise exposure|exposure about \+|exposure \+)\b/i;
const BRIGHT_DOWN = /\b(dark(?:ness|er)?|darken|lower exposure|cut exposure)\b/i;

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return t.length <= n ? t : `${t.slice(0, n - 1).trim()}…`;
}

function subjectsIn(text) {
  const blob = String(text || '').toLowerCase();
  const out = new Set(extractSubjects('', blob));
  for (const [key, re] of LOCAL_SUBJECTS) {
    if (re.test(blob)) out.add(key);
  }
  return [...out].filter((s) => s && !SUBJECT_STOP.has(s));
}

function sharesSubject(a, b) {
  const sa = new Set(subjectsIn(a));
  return subjectsIn(b).some((s) => sa.has(s));
}

function sharedAspectName(keepText, changeText) {
  const ok = extractAspects(keepText, 'ok');
  const ch = extractAspects(changeText, 'edit');
  for (const name of ok) {
    if (ch.has(name)) return name;
  }
  return null;
}

function brightnessDir(text) {
  const t = String(text || '');
  if (BRIGHT_UP.test(t)) return 'up';
  if (BRIGHT_DOWN.test(t)) return 'down';
  return null;
}

function isOppositeChange(keepText, changeText, aspect) {
  if (aspect === 'brightness') {
    const a = brightnessDir(keepText);
    const b = brightnessDir(changeText);
    return !!(a && b && a !== b);
  }
  return true;
}

function keepAdvice(chain) {
  const out = [];
  for (const v of chain || []) {
    for (const k of v.keep || []) {
      if (/\bkeep\b/i.test(k)) out.push({ version: v.id, kind: 'keep', text: k });
    }
    for (const e of v.edits || []) {
      if (/\bkeep\b/i.test(String(e))) out.push({ version: v.id, kind: 'keep_edit', text: e });
    }
  }
  return out;
}

function fixedCalls(chain) {
  const out = [];
  for (const v of chain || []) {
    for (const s of v.improved || []) {
      if (s) out.push({ version: v.id, kind: 'improved', text: s });
    }
    if (FIXED_STATUS.has(v.parent_issue_status) && v.parent_issue_summary) {
      out.push({ version: v.id, kind: 'called_fixed', text: v.parent_issue_summary });
    }
  }
  return out;
}

function changeAdvice(data) {
  const out = [];
  const c = data || {};
  for (const e of c.edits || []) {
    if (e && !/\bkeep\b/i.test(String(e))) out.push({ kind: 'edit', text: e });
  }
  if (c.comparison?.next_step) out.push({ kind: 'next_step', text: c.comparison.next_step });
  return out;
}

function changeProblems(data) {
  const out = [];
  const c = data || {};
  for (const p of [...(c.step2?.points || []), ...(c.step3?.points || [])]) {
    if (p && p.status === 'warn') {
      out.push({ kind: 'warn', text: `${p.label || ''} ${p.text || ''}`.trim() });
    }
  }
  if (c.step4 && !c.step4.no_main_issue) {
    out.push({ kind: 'step4', text: `${c.step4.headline || ''} ${c.step4.body || ''}`.trim() });
  }
  for (const s of c.comparison?.still_holding || []) {
    if (s) out.push({ kind: 'still_holding', text: s });
  }
  return out.filter((x) => x.text);
}

function pushFlag(flags, seen, keep, change, aspect) {
  const key = `${keep.text.slice(0, 40)}|${change.text.slice(0, 40)}`;
  if (seen.has(key)) return;
  seen.add(key);
  const sub = subjectsIn(keep.text).find((s) => subjectsIn(change.text).includes(s)) || aspect;
  flags.push({
    feature: 'advice_reversal',
    subject: sub,
    aspect: aspect || 'keep',
    warn: [{ section: change.kind, text: clip(change.text, 140) }],
    ok: [{ section: keep.kind, text: clip(keep.text, 140) }]
  });
}

function findAdviceReversals(data, chain) {
  if (!Array.isArray(chain) || !chain.length) return [];
  const flags = [];
  const seen = new Set();
  for (const k of keepAdvice(chain)) {
    for (const ch of changeAdvice(data)) {
      if (!sharesSubject(k.text, ch.text)) continue;
      const aspect = sharedAspectName(k.text, ch.text);
      if (!aspect || !isOppositeChange(k.text, ch.text, aspect)) continue;
      pushFlag(flags, seen, k, ch, aspect);
      if (flags.length >= 3) return flags;
    }
  }
  for (const k of fixedCalls(chain)) {
    for (const ch of changeProblems(data)) {
      if (!sharesSubject(k.text, ch.text)) continue;
      pushFlag(flags, seen, k, ch, sharedAspectName(k.text, ch.text) || 'fixed');
      if (flags.length >= 3) return flags;
    }
  }
  return flags;
}

module.exports = { findAdviceReversals, sharesSubject };
