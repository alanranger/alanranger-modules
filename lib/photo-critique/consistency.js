/**
 * Post-critique checks: verdict "because" must name a warn cause;
 * cross-section warn/ok conflicts are flagged for admin (member UI unchanged).
 */

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'under',
  'near', 'onto', 'have', 'has', 'had', 'are', 'was', 'were', 'been', 'being',
  'its', 'his', 'her', 'their', 'them', 'they', 'you', 'your', 'but', 'not',
  'only', 'also', 'than', 'then', 'when', 'where', 'which', 'while', 'about',
  'across', 'after', 'before', 'between', 'through', 'without', 'toward',
  'towards', 'still', 'very', 'just', 'more', 'most', 'some', 'any', 'each',
  'all', 'out', 'off', 'down', 'back', 'there', 'here', 'into', 'such', 'like'
]);

/**
 * Feature families: only flag when a warn text matches warnNeed AND an ok text
 * matches okNeed (true contradiction), not merely shared topic words.
 */
const FEATURE_KEYWORDS = {
  sky_highlights: {
    warnNeed: /clip|clipped|clipping|blown|pure white|near-white|lost detail|featureless|detailless|without detail/i,
    okNeed: /no (meaningful )?clip|no clipped|no real clipping|highlights hold|highlights (are )?fine|suits the high-key|no clipping/i
  },
  edges: {
    warnNeed: /(edge|corner).{0,40}(pull|compet|bright|cut|crowd|cramp|distraction)|bright.{0,20}(edge|corner)/i,
    okNeed: /(edge|corner).{0,40}(clean|fine|ok|comfortable|nothing cut|no slivers)|(clean|empty).{0,20}(edge|water)/i
  },
  sharpness: {
    // Soft feet + sharp eyes is fine; only flag etched/oversharpen vs "no oversharpen" claims.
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

function overlap(aText, bText) {
  const a = new Set(tokens(aText));
  const b = tokens(bText);
  return b.some((w) => a.has(w));
}

function warnItemsForStage(data, stage) {
  if (stage === 'see') {
    return (data.step2?.points || []).filter((p) => p && p.status === 'warn');
  }
  if (stage === 'feel') {
    const from3 = (data.step3?.points || []).map((p) => ({ text: p?.text, status: 'ok' }));
    // FEEL limitations live in step4 (and sometimes step3 if worded as shortfall).
    const feelWarns = [];
    if (data.main_issue_stage === 'feel' && data.step4) {
      feelWarns.push({ text: data.step4.headline || data.step4.body, status: 'warn' });
    }
    const bodyBits = [data.step3?.body, data.step4?.body, data.step4?.headline].filter(Boolean);
    if (!feelWarns.length && data.stage_verdicts?.feel?.verdict === 'partly') {
      feelWarns.push({ text: bodyBits.join(' '), status: 'warn' });
    }
    return feelWarns.length ? feelWarns : from3.filter((p) => /hold|weak|limit|pull|compet/i.test(p.text || ''));
  }
  const tech = (data.technique_lines || []).filter((l) => l && l.status === 'warn');
  if (data.main_issue_stage === 'technique' && data.step4) {
    tech.push({ text: data.step4.headline || data.step4.body, status: 'warn' });
  }
  return tech;
}

function rewriteBecause(warns) {
  const bits = warns
    .map((w) => String(w.text || '').trim())
    .filter(Boolean)
    .slice(0, 2);
  if (!bits.length) return null;
  const joined = bits.join('; ');
  if (joined.split(/\s+/).length <= 30) return joined;
  return `${bits[0].split(/\s+/).slice(0, 28).join(' ')}.`;
}

/**
 * Ensure partly/borderline because cites a warn cause; else repair or flip to clear/sound.
 * Returns { data, fixes[] }.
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
    const cites = warns.some((w) => overlap(because, w.text) || overlap(w.text, because));
    if (cites) continue;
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
    if (p?.status === 'warn') warn.push({ section: 'step2', text: t });
    if (p?.status === 'ok') ok.push({ section: 'step2', text: t });
  }
  for (const l of data.technique_lines || []) {
    const t = String(l?.text || '');
    if (l?.status === 'warn') warn.push({ section: 'technique', text: t });
    if (l?.status === 'ok') ok.push({ section: 'technique', text: t });
  }
  return { warn, ok };
}

/**
 * Flag same feature family as warn in one section and ok in another
 * only when warnNeed and okNeed both match (real contradiction).
 */
function findConsistencyFlags(data) {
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
  return { flags };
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
  runConsistencyPass,
  overlap,
  tokens
};
