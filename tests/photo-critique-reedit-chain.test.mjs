import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  compactVersion,
  formatChain,
  tokenEstimate,
  pickReeditParent,
  walkChainToRoot
} = require('../lib/photo-critique/reedit-chain.js');
const { findAdviceReversals } = require('../lib/photo-critique/advice-reversal.js');
const { reeditInstruction } = require('../lib/photo-critique/claude-call.js');

function row(id, created_at, parent, headline, extra = {}) {
  return {
    id,
    created_at,
    parent_critique_id: parent,
    status: 'complete',
    intention: 'stillness in the fog',
    critique: {
      title: 'Avalon',
      step4: { headline },
      step3: {
        body: extra.working || 'Fog carries the mood.',
        points: extra.points || [{ status: 'ok', label: 'Fog', text: 'Keep the bright empty fog.' }]
      },
      edits: extra.edits || ['Sink the bush into the fog.'],
      comparison: extra.comparison || null
    }
  };
}

test('chain loading: 3 levels oldest-first and labelled', async () => {
  const a = row('a', '2026-12-07T00:27:00Z', null, 'Bush outweighs the ghost trees');
  const b = row('b', '2026-12-07T11:52:00Z', 'a', 'Bush still outweighs the trees', {
    edits: ['Lower saturation so it sinks into the fog.']
  });
  const c = row('c', '2026-12-07T12:14:00Z', 'b', 'Foreground grass outweighs the trees', {
    edits: ['Brush the right-hand bushes; keep their darkness.'],
    comparison: {
      parent_issue_status: 'largely_fixed',
      parent_issue_summary: 'Right-hand bush outweighed the ghost trees.',
      improved: ['The right-hand bush now sits back in the fog.']
    }
  });
  const byId = { a, b, c };
  const chain = await walkChainToRoot('c', async (id) => byId[id]);
  assert.deepEqual(chain.map((r) => r.id), ['a', 'b', 'c']);
  const compact = chain.map(compactVersion);
  const text = formatChain(compact);
  assert.match(text, /oldest first/);
  assert.match(text, /1\) .+ — Main issue: Bush outweighs/);
  assert.match(text, /2\) .+ — Main issue: Bush still outweighs/);
  assert.match(text, /3\) .+ — Main issue: Foreground grass/);
  assert.match(text, /Keep:.*keep their darkness/i);
  assert.ok(text.indexOf('Bush outweighs') < text.indexOf('Foreground grass'));
  const prompt = reeditInstruction({
    main_issue: compact[2].main_issue,
    working: compact[2].working,
    edits: c.critique.edits,
    chain: compact
  });
  assert.match(prompt, /EARLIER VERSIONS/);
  assert.match(prompt, /1\)/);
  assert.match(prompt, /3\)/);
  console.log('Q1240 chain token estimate', tokenEstimate(text));
});

test('newer version choice defaults to latest', () => {
  const requestedId = '4d398304';
  const latestId = 'aae40a56';
  assert.equal(pickReeditParent({ requestedId, latestId, choice: undefined }), latestId);
  assert.equal(pickReeditParent({ requestedId, latestId, choice: 'latest' }), latestId);
  assert.equal(pickReeditParent({ requestedId, latestId, choice: 'this' }), requestedId);
  assert.equal(pickReeditParent({ requestedId, latestId: null, choice: 'latest' }), requestedId);
  assert.equal(pickReeditParent({ requestedId, latestId: requestedId, choice: 'latest' }), requestedId);
});

test('reversal flag fires on keep → change', () => {
  const chain = [
    compactVersion(row('c', '2026-12-07T12:14:00Z', 'b', 'Grass outweighs the trees', {
      edits: ['Brush the right-hand bushes with gentle saturation reduction; keep their darkness, as they frame the pond.'],
      points: [{ status: 'ok', label: 'Bush', text: 'Keep the right-hand bush dark so it frames the pond.' }],
      comparison: {
        parent_issue_status: 'largely_fixed',
        parent_issue_summary: 'Dark right-hand bush outweighed the ghost trees.',
        improved: ['The right-hand bush now sits back in the fog.']
      }
    }))
  ];
  const data = {
    step4: { headline: 'The dark green bush on the right still outweighs the pale trees.' },
    edits: ['Brush over the dark green bush on the right with Exposure about +0.3 so it lifts.'],
    comparison: {
      still_holding: ['The dark bush on the right is still the heaviest, crispest mass.'],
      next_step: 'Brush the right-hand bush to lift its exposure.'
    }
  };
  const flags = findAdviceReversals(data, chain);
  assert.ok(flags.some((f) => f.feature === 'advice_reversal'), JSON.stringify(flags));
  const hit = flags.find((f) => f.feature === 'advice_reversal' && /lift|exposure/i.test(JSON.stringify(f.warn)));
  assert.ok(hit, JSON.stringify(flags));
  assert.equal(hit.subject, 'bush');
  assert.match(JSON.stringify(hit.ok), /keep.{0,40}(bush dark|their darkness)/i);
});
