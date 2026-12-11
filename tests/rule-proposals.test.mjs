import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  textHasProposal,
  classifyProposal,
  mergeLiveWithApproved
} = require('../lib/photo-critique/rule-proposals.js');

const BEYOND = 'In Step 3 Evidence, if the photo clearly goes beyond a literal record of the place (a personal reading, a mood, a deliberate choice of what to include and leave out), name that as one of the strengths in one line.';
const COLOUR = 'When the photographer says the photo is already edited, treat consistent edit choices as decisions, not faults:\n- Black point: in a high-key image';

test('textHasProposal matches live text that already contains the rule', () => {
  assert.equal(textHasProposal(`lead-in\n${BEYOND}\nend`, BEYOND), true);
  assert.equal(textHasProposal('v3.6b with colour limits only', BEYOND), false);
});

test('classifyProposal: live / not_live / superseded', () => {
  const live = `colour block ${COLOUR}\n`;
  const colour = { id: 'c', status: 'approved', section: 'colour limits', proposed_text: COLOUR };
  const beyond = { id: 'b', status: 'approved', section: 'Step 3 → beyond the record', proposed_text: BEYOND };
  const old = { id: 'o', status: 'approved', section: 'Steps 3 and 5', proposed_text: `1. ${BEYOND}`, superseded_by: 'b' };
  const byId = { b: beyond, o: old, c: colour };
  assert.equal(classifyProposal(colour, { liveText: live, liveLabel: 'v3.6b', byId }).live_label, 'approved · live in v3.6b');
  assert.equal(classifyProposal(beyond, { liveText: live, liveLabel: 'v3.6b', byId }).live_label, 'approved, not live: test pending');
  assert.equal(classifyProposal(old, { liveText: live, liveLabel: 'v3.6b', byId }).live_label, 'superseded by Step 3 → beyond the record');
});

test('mergeLiveWithApproved appends stranded and lists superseded as omitted', () => {
  const live = `base ${COLOUR}`;
  const colour = { id: 'c', status: 'approved', section: 'colour', proposed_text: COLOUR };
  const beyond = { id: 'b', status: 'approved', section: 'Step 3 → beyond the record', proposed_text: BEYOND };
  const old = { id: 'o', status: 'approved', section: 'Steps 3 and 5', proposed_text: `1. ${BEYOND}`, superseded_by: 'b' };
  const out = mergeLiveWithApproved(live, [colour, beyond, old]);
  assert.equal(out.included.length, 1);
  assert.equal(out.included[0].id, 'b');
  assert.equal(out.omitted.length, 1);
  assert.equal(out.omitted[0].reason.includes('superseded'), true);
  assert.equal(textHasProposal(out.full_text, BEYOND), true);
  assert.match(out.full_text, /## Approved rule addition \(Step 3 → beyond the record\)/);
});
