import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { costPenceFromUsage, pricesFor, USD_TO_GBP } = require('../lib/photo-critique/pricing.js');
const {
  isTransientApiError,
  buildStructuredRequest,
  parseJsonText,
  CRITIQUE_A_SCHEMA,
  CRITIQUE_B_SCHEMA,
  INTENTIONS_SCHEMA,
  mergeCritiqueParts
} = require('../lib/photo-critique/claude-call.js');
const { validateCritique, mockCritique } = require('../lib/photo-critique/schema.js');

test('Opus and Sonnet prices match Alan’s table', () => {
  expect(pricesFor('claude-opus-5-5')).toMatchObject({ input: 4, output: 20 });
  expect(pricesFor('claude-sonnet-5-5')).toMatchObject({ input: 2, output: 10 });
});

test('cost pence uses USD→GBP config', () => {
  const pence = costPenceFromUsage('claude-opus-5-5', {
    input_tokens: 1_000_000,
    output_tokens: 1_000_000
  });
  expect(pence).toBe(Math.round(24 * USD_TO_GBP * 100 * 100) / 100);
});

test('max_tokens stop is not treated as transient', () => {
  const err = new Error('cut off');
  err.stop_reason = 'max_tokens';
  expect(isTransientApiError(err)).toBe(false);
});

test('structured request uses output_config json_schema and has no tool_choice', () => {
  for (const schema of [CRITIQUE_A_SCHEMA, CRITIQUE_B_SCHEMA, INTENTIONS_SCHEMA]) {
    const req = buildStructuredRequest({
      model: 'claude-opus-5-5',
      systemText: 'x',
      userContent: [{ type: 'text', text: 'hi' }],
      schema,
      maxTokens: 1024,
      criteriaText: 'criteria'
    });
    expect(req.output_config.format.type).toBe('json_schema');
    expect(req.output_config.format.schema).toBeTruthy();
    expect(req.output_config.format.schema.additionalProperties).toBe(false);
    expect(req.tool_choice).toBeUndefined();
    expect(req.tools).toBeUndefined();
  }
});

test('merged A+B mock critique passes full validation', () => {
  const mock = mockCritique({ intention: 'quiet light', genre: 'Wildlife' });
  expect(validateCritique(mock)).toBeNull();
  expect(mock.step1.why_it_matters).toBeTruthy();
  expect(mock.step1.lesson_id).toBeTruthy();
  expect(mock.step1.question_id).toBe('matters');
  expect(mock.four_questions.matters.steps).toContain(1);
  expect(mock.judgement_areas.attention_structure.status).toBe('main_issue');
  expect(mergeCritiqueParts(
    {
      title: mock.title,
      at_a_glance: mock.at_a_glance,
      step1: mock.step1,
      step2: mock.step2,
      step3: mock.step3,
      step4: mock.step4,
      technique_lines: mock.technique_lines,
      edits: mock.edits,
      next_time_habit: mock.next_time_habit
    },
    {
      four_questions: mock.four_questions,
      judgement_areas: mock.judgement_areas,
      diagnosis_type: mock.diagnosis_type,
      principle: mock.principle,
      photo_description: mock.photo_description
    }
  ).principle).toBe(mock.principle);
});

test('parseJsonText reads structured text block', () => {
  const mock = mockCritique({ intention: 'x' });
  const resp = {
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify(mock) }]
  };
  const data = parseJsonText(resp);
  expect(validateCritique(data)).toBeNull();
});

test('parseJsonText fails cleanly on truncated JSON', () => {
  const resp = {
    stop_reason: 'max_tokens',
    content: [{ type: 'text', text: '{"title":' }]
  };
  expect(() => parseJsonText(resp)).toThrow(/Invalid JSON/);
});
