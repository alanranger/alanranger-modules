/**
 * Anthropic calls for Photo Critique via structured outputs (output_config.format).
 */
const Anthropic = require('@anthropic-ai/sdk');
const { costPenceFromUsage } = require('./pricing');

const FULL_MAX_TOKENS = 12000;
const INTENT_MAX_TOKENS = 2048;

function obj(properties, required) {
  return {
    type: 'object',
    additionalProperties: false,
    required,
    properties
  };
}

const glanceSchema = obj(
  {
    sentence: { type: 'string' },
    status: { type: 'string', enum: ['ok', 'attention'] },
    step_range: { type: 'string' }
  },
  ['sentence', 'status', 'step_range']
);

const tagsSchema = obj(
  {
    question: { type: 'string' },
    judgement_area: { type: 'string' }
  },
  ['question', 'judgement_area']
);

const stepSchema = obj(
  {
    body: { type: 'string' },
    tags: tagsSchema,
    why_it_matters: { type: 'string' },
    lesson_link: obj(
      {
        title: { type: 'string' },
        url: { type: 'string' }
      },
      ['title', 'url']
    )
  },
  ['body', 'tags']
);

const techniqueLineSchema = obj(
  {
    ok: { type: 'boolean' },
    text: { type: 'string' }
  },
  ['ok', 'text']
);

const CRITIQUE_SCHEMA = obj(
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
    step2: stepSchema,
    step3: stepSchema,
    step4: stepSchema,
    technique_lines: { type: 'array', items: techniqueLineSchema },
    edits: { type: 'array', items: { type: 'string' } },
    next_time_habit: { type: 'string' },
    four_questions: {
      type: 'array',
      items: obj(
        {
          question: { type: 'string' },
          answer: { type: 'string' },
          step: { type: 'number' }
        },
        ['question', 'answer']
      )
    },
    judgement_areas: {
      type: 'array',
      items: obj(
        {
          area: { type: 'string' },
          question: { type: 'string' },
          answer: { type: 'string' },
          status: { type: 'string' },
          step: { type: 'number' }
        },
        ['area', 'question', 'answer', 'status']
      )
    },
    diagnosis_type: { type: 'string' },
    principle: { type: 'string' },
    photo_description: { type: 'string' },
    suggested_intentions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Empty array when an intention is already set; otherwise unused on Route A.'
    }
  },
  [
    'title', 'at_a_glance', 'step1', 'step2', 'step3', 'step4',
    'technique_lines', 'edits', 'next_time_habit', 'four_questions',
    'judgement_areas', 'diagnosis_type', 'principle', 'photo_description',
    'suggested_intentions'
  ]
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
      items: { type: 'string' },
      description: 'Exactly three distinct intention suggestions.'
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

async function anthropicStructuredCall({
  model,
  systemText,
  userContent,
  schema,
  maxTokens,
  criteriaText
}) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const params = buildStructuredRequest({
    model,
    systemText,
    userContent,
    schema,
    maxTokens,
    criteriaText
  });
  const resp = await client.messages.create(params);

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

function imageBlocks(workingJpeg, cropJpegs = []) {
  const content = [
    {
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: workingJpeg.toString('base64') }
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

async function callFullCritique({
  criteriaText, model, intention, genre, edited, measurements, workingJpeg, cropJpegs, examples
}) {
  const userContent = [
    {
      type: 'text',
      text: `Return the critique JSON. Intention: ${intention}. Genre: ${genre || 'unspecified'}. Already edited: ${edited ? 'yes' : 'no'}.\nMeasurements:\n${JSON.stringify(measurements)}\nWorked examples:\n${JSON.stringify(examples || [])}`
    },
    ...imageBlocks(workingJpeg, cropJpegs)
  ];
  return anthropicStructuredCall({
    model,
    criteriaText,
    systemText: 'Be specific to this photograph. Set suggested_intentions to an empty array when an intention is already set. Include exactly four items in four_questions and judgement_areas; 1–4 short edits.',
    userContent,
    schema: CRITIQUE_SCHEMA,
    maxTokens: FULL_MAX_TOKENS
  });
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
    maxTokens: INTENT_MAX_TOKENS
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
    maxTokens: 64
  });
}

module.exports = {
  FULL_MAX_TOKENS,
  INTENT_MAX_TOKENS,
  CRITIQUE_SCHEMA,
  INTENTIONS_SCHEMA,
  DETECT_GENRE_SCHEMA,
  isTransientApiError,
  buildStructuredRequest,
  parseJsonText,
  callFullCritique,
  callIntentionsOnly,
  callDetectGenre,
  anthropicStructuredCall
};
