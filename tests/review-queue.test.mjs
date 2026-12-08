import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  filterReviewQueue,
  nextUnreviewedInListOrder,
  nextUnreviewedAfter,
  prevUnreviewed,
  queueQuery
} = require('../lib/photo-critique/review-queue.js');

const A = { id: 'a', reviewed: false, status: 'complete', batch_label: 'Recovered' };
const B = { id: 'b', reviewed: false, status: 'complete', batch_label: 'Recovered' };
const C = { id: 'c', reviewed: true, status: 'complete', batch_label: 'Recovered' };
const D = { id: 'd', reviewed: false, status: 'complete', batch_label: 'Other' };
const F = { id: 'f', reviewed: false, status: 'failed', batch_label: 'Recovered' };

test('filter drops reviewed, failed, and other batches', () => {
  const q = filterReviewQueue([A, B, C, D, F], { batch: 'Recovered' });
  assert.deepEqual(q.map((i) => i.id), ['a', 'b']);
});

test('filter drops rules_test rows from the To review queue', () => {
  const r = { id: 'r', reviewed: false, status: 'complete', source: 'rules_test', batch_label: 'Rules test pw-draft' };
  const q = filterReviewQueue([A, r], { batch: 'any' });
  assert.deepEqual(q.map((i) => i.id), ['a']);
});

test('Next is the item after current, not the first in the list', () => {
  const q = [A, B, D];
  assert.equal(nextUnreviewedAfter(q, 'a').id, 'b');
  assert.equal(nextUnreviewedAfter(q, 'b').id, 'd');
});

test('Next wraps to the start only when nothing is left after current', () => {
  assert.equal(nextUnreviewedAfter([A, B], 'b').id, 'a');
  assert.equal(nextUnreviewedAfter([A], 'a'), null);
});

test('Next skips ids already reviewed this session so wrap does not replay them', () => {
  assert.equal(nextUnreviewedAfter([A, B, D], 'd', new Set(['a', 'b'])), null);
  assert.equal(nextUnreviewedAfter([A, B, D], 'b', new Set(['a'])).id, 'd');
});

test('Previous is the item before current', () => {
  assert.equal(prevUnreviewed([A, B], 'b').id, 'a');
  assert.equal(prevUnreviewed([A, B], 'a'), null);
});

test('nextUnreviewedInListOrder uses master list order after save', () => {
  const master = [
    { id: 'a', reviewed: true, status: 'complete', batch_label: 'Recovered' },
    { id: 'b', reviewed: true, status: 'complete', batch_label: 'Recovered' },
    { id: 'c', reviewed: false, status: 'complete', batch_label: 'Recovered' },
    { id: 'd', reviewed: false, status: 'complete', batch_label: 'Recovered' }
  ];
  assert.equal(nextUnreviewedInListOrder(master, 'b', { batch: 'Recovered' }).id, 'c');
  assert.equal(nextUnreviewedInListOrder(master, 'd', { batch: 'Recovered' }).id, 'c');
  assert.equal(nextUnreviewedInListOrder(master, 'c', { batch: 'Recovered' }).id, 'd');
});

test('queueQuery keeps batch and tab', () => {
  assert.deepEqual(queueQuery({ batch: 'Recovered', tab: 'to_review', session: 'x' }), {
    batch: 'Recovered',
    tab: 'to_review'
  });
  assert.deepEqual(queueQuery({ batch: 'any' }), {});
});
