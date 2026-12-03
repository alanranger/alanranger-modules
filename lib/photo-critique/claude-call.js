/**
 * Anthropic calls for Photo Critique via forced tool use (structured JSON).
 */
const Anthropic = require('@anthropic-ai/sdk');
const { costPenceFromUsage } = require('./pricing');

const FULL_MAX_TOKENS = 12000;
const INTENT_MAX_TOKENS = 2048;

const glanceProps = {
  type: 'object',
  required: ['sentence', 'status'],
  properties: {
    sentence: { type: 'string' },
    status: { type: 'string', enum: ['ok', 'attention'] },
    step_range: { type: 'string' }
  }
};

const stepProps = {
  type: 'object',
  required: ['body', 'tags'],
  properties: {
    body: { type: 'string' },
    tags: {
      type: 'object',
      required: ['question', 'judgement_area'],
      properties: {
        question: { type: 'string' },
        judgement_area: { type: 'string' }
      }
    },
    why_it_matters: { type: 'string' },
    lesson_link: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        url: { type: 'string' }
      }
    }
  }
};

const CRITIQUE_TOOL = {
  name: 'submit_critique',
  description: 'Submit the completed photo critique as structured data.',
  input_schema: {
    type: 'object',
    required: [
      'title', 'at_a_glance', 'step1', 'step2', 'step3', 'step4',
      'technique_lines', 'edits', 'next_time_habit', 'four_questions',
      'judgement_areas', 'diagnosis_type'
    ],
    properties: {
      title: { type: 'string' },
      at_a_glance: {
        type: 'object',
        required: ['see', 'feel', 'technique'],
        properties: { see: glanceProps, feel: glanceProps, technique: glanceProps }
      },
      step1: stepProps,
      step2: stepProps,
      step3: stepProps,
      step4: stepProps,
      technique_lines: {
        type: 'array',
        items: {
          type: 'object',
          required: ['ok', 'text'],
          properties: { ok: { type: 'boolean' }, text: { type: 'string' } }
        }
      },
      edits: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 },
      next_time_habit: { type: 'string' },
      four_questions: {
        type: 'array',
        minItems: 4,
        maxItems: 4,
        items: {
          type: 'object',
          required: ['question', 'answer'],
          properties: {
            question: { type: 'string' },
            answer: { type: 'string' },
            step: { type: 'number' }
          }
        }
      },
      judgement_areas: {
        type: 'array',
        minItems: 4,
        maxItems: 4,
        items: {
          type: 'object',
          required: ['area', 'question', 'answer', 'status'],
          properties: {
            area: { type: 'string' },
            question: { type: 'string' },
            answer: { type: 'string' },
            status: { type: 'string' },
            step: { type: 'number' }
          }
        }
      },
      diagnosis_type: { type: 'string' },
      principle: { type: 'string' },
      photo_description: { type: 'string' },
      suggested_intentions: {
        type: ['array', 'null'],
        items: { type: 'string' }
      }
    }
  }
};

const INTENTIONS_TOOL = {
  name: 'submit_intentions',
  description: 'Technical gate summary plus exactly three suggested intentions for Route B.',
  input_schema: {
    type: 'object',
    required: ['technical_gate', 'suggested_intentions'],
    properties: {
      technical_gate: {
        type: 'object',
        required: ['pass', 'notes'],
        properties: {
          pass: { type: 'boolean' },
          notes: { type: 'string' }
        }
      },
      suggested_intentions: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: { type: 'string' }
      },
      technique_preview: {
        type: 'array',
        items: {
          type: 'object',
          properties: { ok: { type: 'boolean' }, text: { type: 'string' } }
        }
      }
    }
  }
};

function isTransientApiError(err) {
  const status = err?.status || err?.statusCode || err?.error?.status;
  if (status === 429 || status === 529 || status === 500 || status === 503) return true;
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('overloaded') || msg.includes('rate limit') || msg.includes('timeout');
}

function extractToolInput(resp, toolName) {
  const block = (resp.content || []).find((c) => c.type === 'tool_use' && c.name === toolName);
  if (!block?.input) {
    const err = new Error(`Model did not return tool ${toolName}`);
    err.stop_reason = resp.stop_reason;
    throw err;
  }
  return block.input;
}

function usageOf(resp) {
  return resp.usage || {};
}

async function anthropicToolCall({
  model,
  systemText,
  userContent,
  tool,
  maxTokens,
  criteriaText
}) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const resp = await client.messages.create({
    model,
    max_tokens: maxTokens,
    tool_choice: { type: 'tool', name: tool.name },
    tools: [tool],
    system: [
      { type: 'text', text: criteriaText, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: systemText }
    ],
    messages: [{ role: 'user', content: userContent }]
  });

  if (resp.stop_reason === 'max_tokens') {
    const err = new Error('Model reply was cut off (max_tokens). Raise the limit or shorten the schema.');
    err.stop_reason = 'max_tokens';
    err.usage = usageOf(resp);
    err.cost_pence = costPenceFromUsage(model, usageOf(resp));
    throw err;
  }

  const input = extractToolInput(resp, tool.name);
  const usage = usageOf(resp);
  return {
    data: input,
    usage,
    stop_reason: resp.stop_reason || null,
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
      text: `Submit the critique with the submit_critique tool. Intention: ${intention}. Genre: ${genre || 'unspecified'}. Already edited: ${edited ? 'yes' : 'no'}.\nMeasurements:\n${JSON.stringify(measurements)}\nWorked examples:\n${JSON.stringify(examples || [])}`
    },
    ...imageBlocks(workingJpeg, cropJpegs)
  ];
  return anthropicToolCall({
    model,
    criteriaText,
    systemText: 'Use submit_critique. Be specific to this photograph. suggested_intentions must be null when an intention is already set.',
    userContent,
    tool: CRITIQUE_TOOL,
    maxTokens: FULL_MAX_TOKENS
  });
}

async function callIntentionsOnly({
  criteriaText, model, genre, edited, measurements, workingJpeg
}) {
  const userContent = [
    {
      type: 'text',
      text: `Route B — no intention yet. Use submit_intentions only: technical gate + exactly 3 suggested intentions. Genre: ${genre || 'unspecified'}. Edited: ${edited ? 'yes' : 'no'}.\nMeasurements:\n${JSON.stringify(measurements)}`
    },
    ...imageBlocks(workingJpeg, [])
  ];
  return anthropicToolCall({
    model,
    criteriaText,
    systemText: 'Use submit_intentions. Keep notes short. Exactly three distinct intention suggestions.',
    userContent,
    tool: INTENTIONS_TOOL,
    maxTokens: INTENT_MAX_TOKENS
  });
}

module.exports = {
  FULL_MAX_TOKENS,
  INTENT_MAX_TOKENS,
  CRITIQUE_TOOL,
  INTENTIONS_TOOL,
  isTransientApiError,
  extractToolInput,
  callFullCritique,
  callIntentionsOnly,
  anthropicToolCall
};
