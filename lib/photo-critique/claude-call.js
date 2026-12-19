/**
 * Anthropic calls for Photo Critique via structured outputs (output_config.format).
 * Full critique is two parallel schemas (A steps + B framework) to stay under Opus grammar limits.
 */
const { costPenceFromUsage } = require('./pricing');
const { createMessage } = require('./anthropic-logged');
const { formatChain } = require('./reedit-chain');
const { STEP2_POINTS_MIN, STEP3_POINTS_MIN } = require('./schema');
const { MAIN_ISSUE_CANDIDATES_SCHEMA, CHECKLIST_PROMPT } = require('./main-issue-checklist');

const FULL_MAX_TOKENS = 8000;
/** B now carries framework + former A2 meta; needs more room than A1 alone. */
const B_MAX_TOKENS = 12000;
const INTENT_MAX_TOKENS = 4096;
/** Re-edit comparison — measured 800 output on failed re-edit-of-re-edit (Dec 2026); headroom ×2.5. */
const COMPARISON_MAX_TOKENS = 2048;
const EDITS_ONLY_MAX_TOKENS = 400;
const CACHE_WARM_MAX_TOKENS = 4;
const DETECT_GENRE_MAX_TOKENS = 64;

function obj(properties, required) {
  return {
    type: 'object',
    additionalProperties: false,
    required,
    properties
  };
}

/** API schemas use plain strings (no enums) so Anthropic grammar stays under limit.
 * Allowed values are enforced in schema.js after the model returns. */
const glanceSchema = obj(
  {
    sentence: { type: 'string' },
    status: { type: 'string' },
    step_range: { type: 'string' }
  },
  ['sentence', 'status', 'step_range']
);

const QUESTION_ID_KEYS = ['matters', 'in_frame', 'leave_out', 'intended'];
const AREA_ID_KEYS = ['purpose_feeling', 'attention_structure', 'relationships', 'review_refinement'];

const fqEntrySchema = obj(
  {
    answer: { type: 'string' },
    steps: { type: 'array', items: { type: 'number' } }
  },
  ['answer', 'steps']
);

const jaEntrySchema = obj(
  {
    status: { type: 'string' },
    answer: { type: 'string' },
    steps: { type: 'array', items: { type: 'number' } }
  },
  ['status', 'answer', 'steps']
);

const stepSchema = obj(
  {
    body: { type: 'string' },
    question_id: { type: 'string' },
    area_ids: { type: 'array', items: { type: 'string' } },
    why_it_matters: { type: 'string' },
    lesson_id: { type: 'number' },
    detail: { type: 'string' }
  },
  ['body', 'question_id', 'area_ids', 'why_it_matters', 'lesson_id', 'detail']
);

/** Optional marker centre as % of frame (0–100). Omitted for whole-frame points. */
const whereSchema = obj(
  {
    x: { type: 'number' },
    y: { type: 'number' }
  },
  ['x', 'y']
);

const techniqueLineSchema = obj(
  {
    status: { type: 'string' },
    text: { type: 'string' },
    detail: { type: 'string' },
    where: whereSchema
  },
  ['status', 'text', 'detail']
);

const step2PointSchema = obj(
  {
    label: { type: 'string' },
    text: { type: 'string' },
    status: { type: 'string' },
    where: whereSchema
  },
  ['label', 'text', 'status']
);

const step3PointSchema = obj(
  { text: { type: 'string' } },
  ['text']
);

const stageVerdictSchema = obj(
  {
    verdict: { type: 'string' },
    because: { type: 'string' }
  },
  ['verdict', 'because']
);

const step2Schema = obj(
  {
    body: { type: 'string' },
    question_id: { type: 'string' },
    area_ids: { type: 'array', items: { type: 'string' } },
    why_it_matters: { type: 'string' },
    lesson_id: { type: 'number' },
    detail: { type: 'string' },
    // Anthropic grammar only allows minItems 0 or 1 — enforce floor in schema.js / run-critique retry.
    points: { type: 'array', minItems: 1, items: step2PointSchema }
  },
  ['body', 'question_id', 'area_ids', 'why_it_matters', 'lesson_id', 'detail', 'points']
);

const step3Schema = obj(
  {
    body: { type: 'string' },
    question_id: { type: 'string' },
    area_ids: { type: 'array', items: { type: 'string' } },
    why_it_matters: { type: 'string' },
    lesson_id: { type: 'number' },
    detail: { type: 'string' },
    points: { type: 'array', minItems: 1, items: step3PointSchema }
  },
  ['body', 'question_id', 'area_ids', 'why_it_matters', 'lesson_id', 'detail', 'points']
);

const step4Schema = obj(
  {
    body: { type: 'string' },
    question_id: { type: 'string' },
    area_ids: { type: 'array', items: { type: 'string' } },
    why_it_matters: { type: 'string' },
    lesson_id: { type: 'number' },
    detail: { type: 'string' },
    headline: { type: 'string' },
    no_main_issue: { type: 'boolean' },
    where: whereSchema
  },
  ['body', 'question_id', 'area_ids', 'why_it_matters', 'lesson_id', 'detail', 'headline', 'no_main_issue']
);

/** Critique A1 — title / glance / steps (grammar-safe half). */
const CRITIQUE_A_STEPS_BASE = obj(
  {
    title: { type: 'string' },
    at_a_glance: obj(
      {
        see: glanceSchema,
        feel: glanceSchema,
        technique: glanceSchema
      },
      ['see', 'feel', 'technique']
    ),
    step1: stepSchema,
    step2: step2Schema,
    step3: step3Schema,
    step4: step4Schema
  },
  ['title', 'at_a_glance', 'step1', 'step2', 'step3', 'step4']
);

const CRITIQUE_A_STEPS_SCHEMA = CRITIQUE_A_STEPS_BASE;

/** Critique A2 — verdicts / technique / edits (+ comparison on re-edit). */
const CRITIQUE_A_META_SCHEMA = obj(
  {
    stage_verdicts: obj(
      {
        see: stageVerdictSchema,
        feel: stageVerdictSchema,
        technique: stageVerdictSchema
      },
      ['see', 'feel', 'technique']
    ),
    main_issue_stage: { type: 'string' },
    technique_lines: { type: 'array', items: techniqueLineSchema },
    edits: { type: 'array', items: { type: 'string' } },
    next_time_habit: { type: 'string' }
  },
  [
    'stage_verdicts', 'main_issue_stage',
    'technique_lines', 'edits', 'next_time_habit'
  ]
);

/** Re-edit only: "Since your first version" comparison — own small call, never nested in A1/B. */
const COMPARISON_SCHEMA = obj(
  {
    improved: { type: 'array', items: { type: 'string' } },
    still_holding: { type: 'array', items: { type: 'string' } },
    next_step: { type: 'string' },
    parent_issue_summary: { type: 'string' },
    parent_issue_status: { type: 'string' },
    since_last: { type: 'string' },
    edits_tried: { type: 'number' },
    edits_total: { type: 'number' }
  },
  ['improved', 'still_holding', 'next_step', 'parent_issue_summary', 'parent_issue_status', 'since_last', 'edits_tried', 'edits_total']
);

function critiqueAMetaSchema(reedit) {
  if (!reedit) return CRITIQUE_A_META_SCHEMA;
  return obj(
    { ...CRITIQUE_A_META_SCHEMA.properties, comparison: COMPARISON_SCHEMA },
    [...CRITIQUE_A_META_SCHEMA.required, 'comparison']
  );
}

/** Merged Critique A shape (validators / UI). Not sent as one Anthropic schema. */
const CRITIQUE_A_SCHEMA = obj(
  {
    ...CRITIQUE_A_STEPS_SCHEMA.properties,
    ...CRITIQUE_A_META_SCHEMA.properties
  },
  [...CRITIQUE_A_STEPS_SCHEMA.required, ...CRITIQUE_A_META_SCHEMA.required]
);

/** @deprecated use critiqueAMetaSchema — kept for callers that expected a single A schema. */
function critiqueASchema(reedit) {
  return obj(
    {
      ...CRITIQUE_A_STEPS_SCHEMA.properties,
      ...critiqueAMetaSchema(reedit).properties
    },
    [
      ...CRITIQUE_A_STEPS_SCHEMA.required,
      ...critiqueAMetaSchema(reedit).required
    ]
  );
}

/** Critique B — framework map + former A2 meta (verdicts/technique/edits). */
const CRITIQUE_B_BASE_SCHEMA = obj(
  {
    four_questions: obj(
      {
        matters: fqEntrySchema,
        in_frame: fqEntrySchema,
        leave_out: fqEntrySchema,
        intended: fqEntrySchema
      },
      QUESTION_ID_KEYS
    ),
    judgement_areas: obj(
      {
        purpose_feeling: jaEntrySchema,
        attention_structure: jaEntrySchema,
        relationships: jaEntrySchema,
        review_refinement: jaEntrySchema
      },
      AREA_ID_KEYS
    ),
    diagnosis_type: { type: 'string' },
    principle: { type: 'string' },
    photo_description: { type: 'string' },
    stage_verdicts: obj(
      {
        see: stageVerdictSchema,
        feel: stageVerdictSchema,
        technique: stageVerdictSchema
      },
      ['see', 'feel', 'technique']
    ),
    main_issue_stage: { type: 'string' },
    technique_lines: { type: 'array', items: techniqueLineSchema },
    edits: { type: 'array', items: { type: 'string' } },
    next_time_habit: { type: 'string' }
  },
  [
    'four_questions', 'judgement_areas', 'diagnosis_type', 'principle', 'photo_description',
    'stage_verdicts', 'main_issue_stage', 'technique_lines', 'edits', 'next_time_habit'
  ]
);

/** B schema (meta always). Comparison is a separate call — never nested here. */
function critiqueBSchema(_reedit) {
  return CRITIQUE_B_BASE_SCHEMA;
}

/** Alias used by validators / batch callers. */
const CRITIQUE_B_SCHEMA = CRITIQUE_B_BASE_SCHEMA;

/** A1 steps only. Re-edit comparison is a separate call so A1 stays under the grammar limit. */
function critiqueAStepsSchema(_reedit, opts = {}) {
  if (!opts.checklist) return CRITIQUE_A_STEPS_BASE;
  return obj({
    ...CRITIQUE_A_STEPS_BASE.properties,
    main_issue_candidates: MAIN_ISSUE_CANDIDATES_SCHEMA
  }, [...CRITIQUE_A_STEPS_BASE.required, 'main_issue_candidates']);
}

/** Merged shape used by validators / UI (not sent to the API as one schema). */
const CRITIQUE_SCHEMA = obj(
  {
    ...CRITIQUE_A_SCHEMA.properties,
    ...CRITIQUE_B_SCHEMA.properties,
    suggested_intentions: { type: 'array', items: { type: 'string' } }
  },
  [...CRITIQUE_A_SCHEMA.required, ...CRITIQUE_B_SCHEMA.required, 'suggested_intentions']
);

const INTENTIONS_SCHEMA = obj(
  {
    technical_gate: obj(
      {
        pass: { type: 'boolean' },
        notes: { type: 'string' }
      },
      ['pass', 'notes']
    ),
    suggested_intentions: {
      type: 'array',
      items: { type: 'string' }
    },
    technique_preview: {
      type: 'array',
      items: techniqueLineSchema
    }
  },
  ['technical_gate', 'suggested_intentions', 'technique_preview']
);

const DETECT_GENRE_SCHEMA = obj(
  { detected_genre: { type: 'string' } },
  ['detected_genre']
);

function isTransientApiError(err) {
  const status = err?.status || err?.statusCode || err?.error?.status;
  if (status === 429 || status === 529 || status === 500 || status === 503) return true;
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('overloaded') || msg.includes('rate limit') || msg.includes('timeout');
}

function usageOf(resp) {
  return resp.usage || {};
}

function parseJsonText(resp) {
  const text = (resp.content || [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('\n')
    .trim();
  if (!text) {
    const err = new Error('Model returned no JSON text');
    err.stop_reason = resp.stop_reason;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    const err = new Error(`Invalid JSON from model: ${e.message}`);
    err.stop_reason = resp.stop_reason;
    throw err;
  }
}

function buildStructuredRequest({
  model,
  systemText,
  userContent,
  schema,
  maxTokens,
  criteriaText
}) {
  return {
    model,
    max_tokens: maxTokens,
    output_config: {
      format: {
        type: 'json_schema',
        schema
      }
    },
    system: [
      { type: 'text', text: criteriaText, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: systemText }
    ],
    messages: [{ role: 'user', content: userContent }]
  };
}

async function sendStructured(params, model, opts = {}) {
  const createOpts = opts.signal ? { signal: opts.signal } : undefined;
  const resp = await createMessage(params, { createOpts, call_kind: opts.call_kind });

  if (resp.stop_reason === 'max_tokens') {
    const err = new Error('Model reply was cut off (max_tokens). Raise the limit or shorten the schema.');
    err.stop_reason = 'max_tokens';
    err.usage = usageOf(resp);
    err.cost_pence = costPenceFromUsage(model, usageOf(resp));
    err.request_id = resp.id || null;
    throw err;
  }

  const data = parseJsonText(resp);
  const usage = usageOf(resp);
  return {
    data,
    usage,
    stop_reason: resp.stop_reason || null,
    request_id: resp.id || null,
    cost_pence: costPenceFromUsage(model, usage),
    tokens_in: (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0),
    tokens_out: usage.output_tokens || 0
  };
}

async function anthropicStructuredCall({
  model, systemText, userContent, schema, maxTokens, criteriaText, call_kind
}) {
  return sendStructured(
    buildStructuredRequest({ model, systemText, userContent, schema, maxTokens, criteriaText }),
    model,
    { call_kind }
  );
}

function imageBlocks(workingJpeg, cropJpegs = []) {
  const content = [
    {
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: workingJpeg.toString('base64') },
      cache_control: { type: 'ephemeral' }
    }
  ];
  for (const crop of cropJpegs) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: crop.toString('base64') }
    });
  }
  return content;
}

function critiqueContextText({ intention, genre, edited, measurements, examples }) {
  return `Intention: ${intention}. Genre: ${genre || 'unspecified'}. Already edited: ${edited ? 'yes' : 'no'}.\nMeasurements:\n${JSON.stringify(measurements)}\nWorked examples:\n${JSON.stringify(examples || [])}`;
}

/** Full-critique images: working + crops. The cache breakpoint on the LAST block is only added
 *  when `cache` is set (CRITIQUE_CACHE_WARM=on experiment); off by default so no write premium. */
function critiqueImageBlocks(workingJpeg, cropJpegs = [], cache = false) {
  const blocks = [{
    type: 'image',
    source: { type: 'base64', media_type: 'image/jpeg', data: workingJpeg.toString('base64') }
  }];
  for (const crop of cropJpegs) {
    blocks.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: crop.toString('base64') }
    });
  }
  if (cache) blocks[blocks.length - 1].cache_control = { type: 'ephemeral' };
  return blocks;
}

/** Context text + working image + crops. When `cache` is set the last image carries the ephemeral
 *  breakpoint (experiment only); A and B cannot actually share it because their schemas differ. */
function cachedCritiquePrefix(args, cache = false) {
  return [
    { type: 'text', text: critiqueContextText(args) },
    ...critiqueImageBlocks(args.workingJpeg, args.cropJpegs || [], cache)
  ];
}

function buildCritiqueRequest({ model, criteriaText, args, instruction, schema, maxTokens }) {
  const cache = cacheWarmEnabled();
  const criteriaBlock = { type: 'text', text: criteriaText };
  if (cache) criteriaBlock.cache_control = { type: 'ephemeral' };
  return {
    model,
    max_tokens: maxTokens,
    output_config: { format: { type: 'json_schema', schema } },
    system: [criteriaBlock],
    messages: [{ role: 'user', content: [...cachedCritiquePrefix(args, cache), { type: 'text', text: instruction }] }]
  };
}

/** Cache-warm: identical cached prefix, trivial trailing text, tiny max_tokens. Writing the
 *  cache once lets the parallel A + B calls each read it instead of both paying full price. */
async function warmCritiqueCache(args) {
  const started = Date.now();
  const resp = await createMessage({
    model: args.model,
    max_tokens: CACHE_WARM_MAX_TOKENS,
    system: [{ type: 'text', text: args.criteriaText, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: [...cachedCritiquePrefix(args, true), { type: 'text', text: 'Reply with: ok' }] }]
  }, { call_kind: 'cache_warm' });
  const usage = usageOf(resp);
  return {
    usage,
    warm_ms: Date.now() - started,
    request_id: resp.id || null,
    stop_reason: resp.stop_reason || null,
    cost_pence: costPenceFromUsage(args.model, usage),
    tokens_in: (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0),
    tokens_out: usage.output_tokens || 0
  };
}

/** Shared across A1 and B — one aspect, one owner (prevents opposite sky judgements). */
const ASPECT_OWNERSHIP_RULE =
  'ASPECT OWNERSHIP (one observation, one verdict): Technique owns tone, detail, clipping and highlight/shadow quality — decide once whether brightness or lack of detail is a fault or suits the intention. Step 2 owns where the eye goes only — it may say a bright corner draws the eye, but must not judge detail, clipping, or "gone white". Edits must agree with Technique\'s ✓/! for the same aspect; do not pull whites down when Technique marked the sky ok unless the edit is explicitly about the eye path and says so.';

const MOVEMENT_BLUR_RULE =
  'MOVEMENT BLUR: long-exposure movement blur, ghosting, or "moved during the exposure" is a technique line with status unknown, plus the accept-or-clone options. Only mark it warn if the stated intention explicitly needs that subject sharp (e.g. the bird\'s sharp eye). A blurred subject alone never makes TECHNIQUE borderline.';

const MAIN_ISSUE_EDIT_RULE =
  'When step4.no_main_issue is false, the first edits item MUST begin exactly "Main issue:" and give a concrete local method plus where to apply it for the Step 4 headline. Later edits cover other issues. When step4.no_main_issue is true, the first edit MUST begin "Refinement:" — never write "Main issue:".';

const NO_MAIN_ISSUE_RULE =
  'NO MAIN ISSUE: if nothing visible at normal viewing size materially limits the intention, set step4.no_main_issue true, step4.headline exactly "No main issue: refinements only", body as small optional refinements, main_issue_stage "none", and no judgement_areas status main_issue. Never promote a minor refinement into a main issue. If any Step 2 point or Technique line is "!", no_main_issue MUST be false.';

const STEPS_SYSTEM = [
  'Critique A1 — title, at_a_glance, and step1–step4 only. Be specific to this photograph.',
  ASPECT_OWNERSHIP_RULE,
  'Each of step1–step4 needs: body, why_it_matters, lesson_id (26–35 from the criteria table; use 30 for simplification), question_id (matters|in_frame|leave_out|intended), area_ids (one or more of purpose_feeling|attention_structure|relationships|review_refinement), detail (string; use "" when none).',
  'NO DROPPED POINTS: changing to labelled points is FORMAT only. Keep every observation in full — every route/separation/edge/distraction/horizon note, every Step 3 strength, every Step 4 sentence. Do not merge, drop, or shorten points to fit a quota.',
  `step2.points: REQUIRED, at least ${STEP2_POINTS_MIN} separate objects {label, text, status: ok|warn, optional where:{x,y}}. Edge-pass checklist — cover each as its own point: Route, Separation, Top edge, Right edge, Bottom edge, Left edge, Distracted elements, Horizon/lines, Moving subject (plus any other clear observations). NEVER collapse the checklist into one Route paragraph or into step2.body — even when the intention is long, informal, or misspelt. status must match the text: warn only when the point describes a real problem; ok when the point is fine/positive. ✓/ok points count toward the minimum — do not invent extra faults to pad. A long-exposure moving subject is a choice: mark that point ok (✓) with accept-or-clone wording — never warn for blur alone. For Top edge / sky: talk about eye-path and attention only (e.g. draws the eye); do not say gone white, lost detail, or clipping — Technique owns those.`,
  'WHERE markers: for every warn (!) point, set where:{x,y} as the centre of the named element (post, bird, cluster, corner) in % of frame width/height from top-left (0–100). Whole-frame points omit where. Do not change point text or counts.',
  'step3.points: REQUIRED, at least 3 items {text} — what is working; all strengths (page shows ✓); one point per strength.',
  'step4.no_main_issue: boolean. If false, step4.headline is one bold line ≤25 words naming the main issue and step4.body the diagnosis; set step4.where:{x,y} on that element (omit only if whole-frame). If true, headline is exactly "No main issue: refinements only" and body lists optional refinements.',
  NO_MAIN_ISSUE_RULE,
  'PLAIN LANGUAGE: body, points.text, and at_a_glance.sentence must contain NO raw measurements (no percentiles like p0.5, no /255, no RGB triples, no pixel coordinates, no "row/column"). Put those numbers only in detail.',
  'step2.detail and step4.detail hold the edge-pass / diagnosis measurements when useful; step1 and step3 detail are usually "".',
  'Do NOT restate the photographer\'s intention in step1.body — the page already quotes it.',
  'SAY THE MAIN ISSUE ONCE: step4.body is the ONLY full explanation of what holds the photo back. Keep step4 depth; do not shorten it.',
  'at_a_glance.see.sentence: if the eye path IS the main issue, one short clause then "→ main issue, Step 4" (still ≤20 words). Do not restate step4.',
  'at_a_glance.feel.sentence: name what carries the feeling only. Never restate the main issue or step4.',
  'step2.body: summary of the eye-path (points are primary). If step2.why_it_matters would only restate step4, set it to exactly "See Step 4." — otherwise a short non-repeating reason.',
  'HIGHLIGHTS / CLIPPING: do NOT judge tone, detail, clipping, or "gone white" in Step 2 — Technique owns those (see ASPECT OWNERSHIP). If a bright area pulls attention, say only that it draws the eye; put raw highlight counts in detail only.',
  'title: a SHORT subtitle ≤ 8 words (no raw measurements).',
  'at_a_glance.sentence ≤ 20 words each.',
  'step_range must be exactly "1–2" for see, "3–4" for feel, "5" for technique.',
  'status on at_a_glance cards: ok or attention.'
].join(' ');

const STEPS_FINAL = 'Return Critique A1 JSON only (title, at_a_glance, step1–step4). title ≤8 words. Plain language in text/body/points; measurements only in detail fields. Word caps: at_a_glance ≤20 words; step4.headline ≤25 words. step1.body must not repeat the intention quote. When no_main_issue is false, the main issue is fully only in step4; SEE may end "→ main issue, Step 4"; FEEL must not restate it; step2.why_it_matters = "See Step 4." when it would repeat step4. When no_main_issue is true, headline is exactly "No main issue: refinements only".';

const META_SYSTEM = [
  'Critique A2 — stage_verdicts, main_issue_stage, technique_lines, edits, next_time_habit. Be specific to this photograph.',
  ASPECT_OWNERSHIP_RULE,
  'NO DROPPED POINTS: keep every technique observation and every edit. Do not merge, drop, or shorten to fit a quota.',
  'stage_verdicts: see and feel each {verdict: clear|partly, because ≤30 words}; technique {verdict: sound|borderline, because ≤30 words}. because = one plain sentence naming the actual cause.',
  'main_issue_stage: see|feel|technique when there is a main issue (that stage verdict must be partly/borderline, not clear/sound). Use none when step4.no_main_issue is true.',
  'FEEL may be clear when the mood lands; do not default FEEL to partly.',
  'PLAIN LANGUAGE: technique_lines.text and edits must contain NO raw measurements. Put those numbers only in technique_lines.detail.',
  'Each technique_lines item: {status: ok|warn|unknown, text (plain, ≤10 words), detail (measurements or ""), optional where:{x,y}}. status ok = clear strength or fine as-is. warn = limitation worth fixing. unknown = cannot judge from this file — unknown never counts toward the technique verdict. If ANY technique_lines item has status warn, technique stage_verdicts.verdict MUST be borderline (never sound). For every warn line about a specific place, set where:{x,y} (% of frame); omit where for whole-frame tone.',
  MOVEMENT_BLUR_RULE,
  'Edit amounts such as "−0.3 exposure" are practical instructions and MAY stay in edits.',
  '1–4 short edits that stay consistent with your own checks — do not propose fixing something you marked ok/✓.',
  MAIN_ISSUE_EDIT_RULE,
  NO_MAIN_ISSUE_RULE,
  'next_time_habit: one plain habit for next time out.'
].join(' ');

const META_FINAL = 'Return Critique A2 JSON only. Word caps: technique_lines.text ≤10 words; stage_verdicts.*.because ≤30 words. One main_issue_stage only.';

/** Extra Critique A instructions when this is a re-edit of an earlier critique. */
function reeditInstruction(reedit) {
  const edits = Array.isArray(reedit.edits) ? reedit.edits : [];
  const editList = edits.length
    ? edits.map((e, i) => `${i + 1}) ${e}`).join(' ')
    : 'none recorded';
  const chainText = formatChain(reedit.chain);
  const parentBlock = chainText || [
    `First critique main issue (Step 4): ${reedit.main_issue}`,
    `What was working last time (Step 3): ${reedit.working}`,
    `Edits suggested last time (${edits.length}): ${editList}`
  ].join(' ');
  return [
    'THIS IS A RE-EDIT of the SAME photograph, judged against the SAME intention as the first critique.',
    parentBlock,
    'Judge this new file against that same intention. Do not return a comparison object — that is a separate call.'
  ].join(' ');
}

function compactStepPoints(points) {
  return (points || []).map((p) => ({
    label: p?.label || '',
    text: p?.text || '',
    status: p?.status || 'ok'
  }));
}

function comparisonInstruction(reedit, data) {
  const edits = Array.isArray(reedit.edits) ? reedit.edits : [];
  const editList = edits.length
    ? edits.map((e, i) => `${i + 1}) ${e}`).join(' ')
    : 'none recorded';
  const newEdits = Array.isArray(data?.edits) ? data.edits : [];
  const parentNoMain = !!reedit.parent_no_main_issue;
  const chainText = formatChain(reedit.chain);
  const lastIssue = reedit.last_main_issue || 'not recorded';
  return [
    'Compare this re-edit with the ORIGINAL (first upload) and with the LAST version in the chain.',
    parentNoMain
      ? 'The original critique had no main issue (refinements only). parent_issue_summary = "No main issue". parent_issue_status = fixed. Compare the refinements, not a missing diagnosis.'
      : `Original critique main issue (Step 4): ${reedit.main_issue}`,
    `Last version main issue: ${lastIssue}.`,
    chainText || `Edits suggested last time (${edits.length}): ${editList}`,
    `This version Step 2 points: ${JSON.stringify(compactStepPoints(data?.step2?.points))}`,
    `This version Step 3 points: ${JSON.stringify(compactStepPoints(data?.step3?.points))}`,
    `This version Step 4 headline: ${data?.step4?.headline || ''}`,
    `This version Step 4 body: ${data?.step4?.body || ''}`,
    `This version technique: ${JSON.stringify(data?.technique_lines || [])}`,
    `This version edits: ${JSON.stringify(newEdits)}`,
    'The critique below was judged at full resolution and is the authority on the re-edit\'s current state. Never call something \'still holding\' that the critique marks ✓, and never call something \'improved\' that the critique marks as a problem. If the thumbnails disagree with the critique, follow the critique.',
    'If two images are attached: first is the ORIGINAL thumb, second is this re-edit thumb.',
    'improved = 1–3 short plain bullets of what got better since the ORIGINAL. still_holding = 0–2 short bullets of what still limits it versus the LAST version. next_step = one short practical action versus the last version. since_last = one short plain line of what changed since the last version.',
    parentNoMain
      ? 'parent_issue_summary must be exactly "No main issue"; parent_issue_status must be fixed.'
      : 'parent_issue_summary = the ORIGINAL critique\'s main issue restated in ≤14 plain words (no raw measurements). parent_issue_status = your honest judgement of that original main issue now: fixed | largely_fixed | partly | not_yet.',
    `edits_tried = integer estimate of how many of the last version's suggested edits appear applied; edits_total = ${edits.length}.`,
    'Plain language only; state uncertainty honestly; never invent measurements.'
  ].join(' ');
}

function cropContextNote(args) {
  const cropPx = Number(args.crop_px) || 0;
  const w = Number(args.source_width) || 0;
  const h = Number(args.source_height) || 0;
  if (!cropPx) {
    return 'Nine 100% detail crops follow the working image (corners, edge-centres, centre).';
  }
  const short = Math.min(w || cropPx * 3, h || cropPx * 3) || cropPx * 3;
  const third = short > 0 ? Math.round((cropPx / short) * 100) : 33;
  const small = args.small_file || cropPx < 256;
  return [
    `Nine 100% detail crops follow: each is a ${cropPx}×${cropPx}px square (~${third}% of the short edge / a third of the frame at native pixels).`,
    small
      ? 'This is a small file — say honestly when sharpness/detail cannot be judged (technique status unknown); do not invent 100% findings.'
      : 'Use them for real close-up checks (sharpness, haloes, clipping spots, edges).'
  ].join(' ');
}

/** Critique A = A1 steps only (parallel with B). Re-edit comparison is a later small call. */
async function callCritiqueSteps(args) {
  const reedit = args.reedit || null;
  const cropNote = cropContextNote(args);
  const prompt = args.checklistPrompt || CHECKLIST_PROMPT;
  const list = args.mainIssueChecklist ? `\n\n${prompt}` : '';
  const instruction = reedit
    ? `${STEPS_SYSTEM}${list}\n\n${cropNote}\n\n${reeditInstruction(reedit)}\n\n${STEPS_FINAL}`
    : `${STEPS_SYSTEM}${list}\n\n${cropNote}\n\n${STEPS_FINAL}`;
  return sendStructured(buildCritiqueRequest({
    model: args.model,
    criteriaText: args.criteriaText,
    args,
    instruction,
    schema: critiqueAStepsSchema(reedit, { checklist: !!args.mainIssueChecklist }),
    maxTokens: FULL_MAX_TOKENS
  }), args.model, { signal: args.signal, call_kind: 'critique' });
}

const callCritiqueA1 = callCritiqueSteps;

const FRAMEWORK_SYSTEM = [
  'Critique B — framework map PLUS stage_verdicts, main_issue_stage, technique_lines, edits, next_time_habit.',
  ASPECT_OWNERSHIP_RULE,
  'four_questions keys: matters, in_frame, leave_out, intended — each {answer ≤15 words plain language (no raw measurements), steps: array of ints 1–5}.',
  'judgement_areas keys: purpose_feeling, attention_structure, relationships, review_refinement — each {status, answer ≤15 words plain language, steps: array of ints 1–5}.',
  'A card may list more than one step (e.g. leave_out steps [2,5]).',
  'status must be one of strength|fine|main_issue|room_to_improve. When step4.no_main_issue is false, exactly ONE area is main_issue and its steps must include 4. When step4.no_main_issue is true, ZERO areas are main_issue.',
  'SAY THE MAIN ISSUE ONCE: do not restate Critique A step4. four_questions.intended.answer = short verdict then "→ Step 4" (≤15 words). The main_issue judgement_areas.*.answer must be a real one-line summary of the main issue (≤15 words), never the placeholder "See Step 4." — the UI step link carries that pointer. Other judgement answers stay brief and must not rephrase the full diagnosis.',
  'UI supplies all labels — return answers only. Include principle and photo_description.',
  'NO DROPPED POINTS: keep every technique observation and every edit. Do not merge, drop, or shorten to fit a quota.',
  'stage_verdicts: see and feel each {verdict: clear|partly, because ≤30 words}; technique {verdict: sound|borderline, because ≤30 words}. because = one plain sentence naming the actual cause.',
  'main_issue_stage: see|feel|technique when there is a main issue (that stage verdict must be partly/borderline, not clear/sound). Use none when step4.no_main_issue is true.',
  'FEEL may be clear when the mood lands; do not default FEEL to partly.',
  'PLAIN LANGUAGE: technique_lines.text and edits must contain NO raw measurements. Put those numbers only in technique_lines.detail.',
  'Each technique_lines item: {status: ok|warn|unknown, text (plain, ≤10 words), detail (measurements or ""), optional where:{x,y}}. status ok = clear strength or fine as-is. warn = limitation worth fixing. unknown = cannot judge from this file — unknown never counts toward the technique verdict. If ANY technique_lines item has status warn, technique stage_verdicts.verdict MUST be borderline (never sound). For every warn line about a specific place, set where:{x,y} (% of frame); omit where for whole-frame tone.',
  MOVEMENT_BLUR_RULE,
  'Edit amounts such as "−0.3 exposure" are practical instructions and MAY stay in edits.',
  '1–4 short edits that stay consistent with technique_lines — do not propose fixing something you marked ok/✓ for the same aspect.',
  MAIN_ISSUE_EDIT_RULE,
  NO_MAIN_ISSUE_RULE,
  'next_time_habit: one plain habit for next time out.'
].join(' ');

const FRAMEWORK_FINAL = [
  'Return Critique B JSON only (framework + verdicts/technique/edits).',
  'Use steps arrays. Plain-language answers ≤15 words (no raw measurements).',
  'Exactly one main_issue including step 4, unless step4.no_main_issue is true (then none). intended ends "→ Step 4" when there is a main issue; else a short refinement pointer. Main_issue answer is a real ≤15-word summary (never "See Step 4.").',
  'Word caps: technique_lines.text ≤10 words; stage_verdicts.*.because ≤30 words. One main_issue_stage only.'
].join(' ');

async function callCritiqueFramework(args) {
  const cropNote = cropContextNote(args);
  return sendStructured(buildCritiqueRequest({
    model: args.model,
    criteriaText: args.criteriaText,
    args,
    instruction: `${FRAMEWORK_SYSTEM}\n\n${cropNote}\n\n${FRAMEWORK_FINAL}`,
    schema: critiqueBSchema(args.reedit),
    maxTokens: B_MAX_TOKENS
  }), args.model, { signal: args.signal, call_kind: 'critique' });
}

/** @deprecated A2 folded into B — kept for scripts that still import the name. */
async function callCritiqueA2(args) {
  return callCritiqueFramework(args);
}

const EDITS_ONLY_SCHEMA = obj({ edit: { type: 'string' } }, ['edit']);

function schemaJsonBytes(schema) {
  return Buffer.byteLength(JSON.stringify(schema), 'utf8');
}

/** One small call: a single Step 5 edit for the Step 4 headline. No images. */
async function callCritiqueEditsOnly({ model, criteriaText, headline, techniqueLines, edits }) {
  const instruction = [
    MAIN_ISSUE_EDIT_RULE,
    `Step 4 headline: ${headline || ''}`,
    `Technique lines: ${JSON.stringify(techniqueLines || [])}`,
    `Existing edits (will be kept; your edit is prepended): ${JSON.stringify(edits || [])}`,
    'Return one edit only. Start with "Main issue:" then a concrete local method and where to apply it.'
  ].join('\n');
  return sendStructured(buildStructuredRequest({
    model,
    criteriaText,
    systemText: 'Photo critique Step 5 editor. Return one Main issue edit only.',
    userContent: [{ type: 'text', text: instruction }],
    schema: EDITS_ONLY_SCHEMA,
    maxTokens: EDITS_ONLY_MAX_TOKENS
  }), model, { call_kind: 'critique' });
}

/** Re-edit comparison only. Tiny schema. Optional original + re-edit thumbs. */
async function callCritiqueComparison({
  model, criteriaText, reedit, data, parentThumbJpeg, childThumbJpeg
}) {
  const userContent = [];
  if (parentThumbJpeg) {
    userContent.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: parentThumbJpeg.toString('base64') }
    });
  }
  if (childThumbJpeg) {
    userContent.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: childThumbJpeg.toString('base64') }
    });
  }
  userContent.push({ type: 'text', text: comparisonInstruction(reedit, data) });
  return sendStructured(buildStructuredRequest({
    model,
    criteriaText,
    systemText: 'Photo critique re-edit comparison. Return the comparison object only.',
    userContent,
    schema: COMPARISON_SCHEMA,
    maxTokens: COMPARISON_MAX_TOKENS
  }), model, { call_kind: 'comparison' });
}

function mergeCritiqueParts(partA, partB) {
  return {
    ...partA,
    ...partB,
    suggested_intentions: []
  };
}

/**
 * OFF by default. Prompt-cache warming does NOT help this A/B design: with structured outputs
 * the per-route JSON schema sits at the FRONT of the cached prefix, so Critique A and Critique B
 * share no cacheable prefix and a schema-less warm cannot serve either — it only adds a third
 * cache write (measured 29.4p → 41.3p, +~5s wall). Left behind CRITIQUE_CACHE_WARM=on purely so
 * the experiment can be reproduced; members always run with it off (cheapest: no cache_control).
 */
function cacheWarmEnabled() {
  return String(process.env.CRITIQUE_CACHE_WARM || '').toLowerCase() === 'on';
}

/**
 * Two parallel structured calls (A + B), then merge. When CRITIQUE_CACHE_WARM=on a warm request
 * runs first (experiment only — see cacheWarmEnabled); by default there is no warm and the A/B
 * requests carry no cache_control, so members pay plain input price (no wasted write premium).
 */
async function callFullCritique(args) {
  let warm = null;
  if (cacheWarmEnabled()) {
    try { warm = await warmCritiqueCache(args); } catch (_e) { warm = null; }
  }
  const [outA, outB] = await Promise.all([
    callCritiqueSteps(args),
    callCritiqueFramework(args)
  ]);
  const parts = warm ? [warm, outA, outB] : [outA, outB];
  const usage = {};
  for (const part of parts) {
    for (const key of Object.keys(part.usage || {})) {
      usage[key] = (usage[key] || 0) + (part.usage[key] || 0);
    }
  }
  return {
    data: mergeCritiqueParts(outA.data, outB.data),
    usage,
    warm,
    stop_reason: outA.stop_reason === 'end_turn' && outB.stop_reason === 'end_turn'
      ? 'end_turn'
      : (outA.stop_reason || outB.stop_reason),
    request_id: `${outA.request_id || ''}+${outB.request_id || ''}`,
    request_ids: [outA.request_id, outB.request_id],
    parts: [outA, outB],
    cost_pence: parts.reduce((s, p) => s + (p.cost_pence || 0), 0),
    tokens_in: (outA.tokens_in || 0) + (outB.tokens_in || 0),
    tokens_out: (outA.tokens_out || 0) + (outB.tokens_out || 0)
  };
}

async function callIntentionsOnly({
  criteriaText, model, genre, edited, measurements, workingJpeg
}) {
  const userContent = [
    {
      type: 'text',
      text: `Route B — no intention yet. Return technical gate + exactly 3 suggested intentions. Genre: ${genre || 'unspecified'}. Edited: ${edited ? 'yes' : 'no'}.\nMeasurements:\n${JSON.stringify(measurements)}`
    },
    ...imageBlocks(workingJpeg, [])
  ];
  return anthropicStructuredCall({
    model,
    criteriaText,
    systemText: 'Keep notes short. Exactly three distinct intention suggestions in suggested_intentions.',
    userContent,
    schema: INTENTIONS_SCHEMA,
    maxTokens: INTENT_MAX_TOKENS,
    call_kind: 'intentions'
  });
}

async function callDetectGenre({ model, workingJpeg }) {
  const userContent = [
    {
      type: 'text',
      text: 'Name the best-fit photography genre for admin filters only (e.g. Landscape, Wildlife, Street, Portrait, Macro, Architecture, Other). One short label.'
    },
    ...imageBlocks(workingJpeg, [])
  ];
  return anthropicStructuredCall({
    model,
    criteriaText: 'Return only the JSON object with detected_genre.',
    systemText: 'One short genre label. No explanation.',
    userContent,
    schema: DETECT_GENRE_SCHEMA,
    maxTokens: DETECT_GENRE_MAX_TOKENS,
    call_kind: 'genre'
  });
}

module.exports = {
  FULL_MAX_TOKENS,
  B_MAX_TOKENS,
  INTENT_MAX_TOKENS,
  COMPARISON_MAX_TOKENS,
  EDITS_ONLY_MAX_TOKENS,
  CACHE_WARM_MAX_TOKENS,
  DETECT_GENRE_MAX_TOKENS,
  CRITIQUE_SCHEMA,
  STEP2_POINTS_MIN,
  STEP3_POINTS_MIN,
  CRITIQUE_A_SCHEMA,
  CRITIQUE_A_STEPS_SCHEMA,
  CRITIQUE_A_META_SCHEMA,
  CRITIQUE_B_SCHEMA,
  COMPARISON_SCHEMA,
  critiqueASchema,
  critiqueAMetaSchema,
  critiqueAStepsSchema,
  critiqueBSchema,
  reeditInstruction,
  INTENTIONS_SCHEMA,
  DETECT_GENRE_SCHEMA,
  isTransientApiError,
  buildStructuredRequest,
  buildCritiqueRequest,
  cachedCritiquePrefix,
  parseJsonText,
  callFullCritique,
  callCritiqueSteps,
  callCritiqueA1,
  callCritiqueA2,
  callCritiqueFramework,
  warmCritiqueCache,
  cacheWarmEnabled,
  ASPECT_OWNERSHIP_RULE,
  MOVEMENT_BLUR_RULE,
  MAIN_ISSUE_EDIT_RULE,
  NO_MAIN_ISSUE_RULE,
  STEPS_SYSTEM,
  META_SYSTEM,
  STEPS_FINAL,
  FRAMEWORK_SYSTEM,
  FRAMEWORK_FINAL,
  mergeCritiqueParts,
  callIntentionsOnly,
  callDetectGenre,
  callCritiqueEditsOnly,
  callCritiqueComparison,
  EDITS_ONLY_SCHEMA,
  schemaJsonBytes,
  comparisonInstruction,
  compactStepPoints,
  anthropicStructuredCall,
  sendStructured
};
