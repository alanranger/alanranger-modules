import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PAGE_SIZE, THUMB_BATCH, parseAdminListQuery, firstPageIds } = require('../lib/photo-critique/admin-list-query.js');

test('page size is 25', () => {
  assert.equal(PAGE_SIZE, 25);
});

test('parseAdminListQuery defaults to list', () => {
  const q = parseAdminListQuery({ query: {} });
  assert.equal(q.view, 'list');
  assert.deepEqual(q.ids, []);
});

test('thumbs view parses ids and caps at 50', () => {
  const ids = Array.from({ length: 60 }, (_, i) => `id${i}`);
  const q = parseAdminListQuery({ query: { view: 'thumbs', ids: ids.join(',') } });
  assert.equal(q.view, 'thumbs');
  assert.equal(q.ids.length, THUMB_BATCH);
  assert.equal(q.ids[0], 'id0');
});

test('queue view is recognised', () => {
  const q = parseAdminListQuery({ query: { view: 'queue' } });
  assert.equal(q.view, 'queue');
});

test('firstPageIds takes the first 25', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}` }));
  const ids = firstPageIds(rows);
  assert.equal(ids.length, 25);
  assert.equal(ids[0], 'c0');
  assert.equal(ids[24], 'c24');
});
