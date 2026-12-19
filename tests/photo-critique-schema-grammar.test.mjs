import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  critiqueAStepsSchema,
  critiqueBSchema,
  CRITIQUE_A_STEPS_SCHEMA,
  CRITIQUE_B_SCHEMA,
  COMPARISON_SCHEMA,
  EDITS_ONLY_SCHEMA,
  INTENTIONS_SCHEMA,
  DETECT_GENRE_SCHEMA,
  schemaJsonBytes
} = require('../lib/photo-critique/claude-call.js');

/** The re-edit A1+comparison payload that 400'd live (JSON bytes). Compiled grammar is larger. */
function a1WithComparison() {
  const base = CRITIQUE_A_STEPS_SCHEMA;
  return {
    type: 'object',
    additionalProperties: false,
    required: [...base.required, 'comparison'],
    properties: { ...base.properties, comparison: COMPARISON_SCHEMA }
  };
}

test('re-edit A1 schema is identical to the working normal A1 (no nested comparison)', () => {
  const normal = critiqueAStepsSchema(null);
  const reedit = critiqueAStepsSchema({ main_issue: 'x', edits: [] });
  assert.equal(schemaJsonBytes(reedit), schemaJsonBytes(normal));
  assert.equal(schemaJsonBytes(normal), schemaJsonBytes(CRITIQUE_A_STEPS_SCHEMA));
  assert.equal(JSON.stringify(reedit), JSON.stringify(normal));
});

test('live schemas stay under the JSON size that failed with nested comparison', () => {
  const failed = schemaJsonBytes(a1WithComparison());
  const live = {
    A1: schemaJsonBytes(critiqueAStepsSchema(null)),
    B: schemaJsonBytes(critiqueBSchema(null)),
    comparison: schemaJsonBytes(COMPARISON_SCHEMA),
    edits_only: schemaJsonBytes(EDITS_ONLY_SCHEMA),
    intentions: schemaJsonBytes(INTENTIONS_SCHEMA),
    detect_genre: schemaJsonBytes(DETECT_GENRE_SCHEMA)
  };
  assert.ok(failed > live.A1, `trap ${failed} should exceed A1 ${live.A1}`);
  for (const [name, n] of Object.entries(live)) {
    assert.ok(n < failed, `${name} ${n}b must stay below failed A1+comparison ${failed}b`);
  }
  assert.ok(live.comparison < 800);
  assert.ok(live.edits_only < 400);
  assert.equal(schemaJsonBytes(CRITIQUE_B_SCHEMA), live.B);
  const checklistA1 = schemaJsonBytes(critiqueAStepsSchema(null, { checklist: true }));
  assert.ok(checklistA1 < failed, `checklist A1 ${checklistA1}b must stay below failed ${failed}b`);
});
