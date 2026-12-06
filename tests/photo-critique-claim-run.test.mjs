import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  claimCritiqueRun,
  isStaleTimestamp,
  STALE_MS
} = require('../lib/photo-critique/claim-run.js');

function makeSb(store) {
  return {
    from() {
      const ctx = { op: null, patch: null, filters: {} };
      const api = {
        update(p) { ctx.op = 'update'; ctx.patch = p; return api; },
        select() { return api; },
        eq(k, v) { ctx.filters[k] = v; return api; },
        in(k, arr) { ctx.filters[`${k}_in`] = arr; return api; },
        lt(k, v) { ctx.filters[`${k}_lt`] = v; return api; },
        async maybeSingle() {
          const row = store.row;
          if (ctx.op !== 'update') {
            return { data: row ? { ...row } : null, error: null };
          }
          if (!row) return { data: null, error: null };
          if (ctx.filters.id && row.id !== ctx.filters.id) return { data: null, error: null };
          if (ctx.filters.status_in && !ctx.filters.status_in.includes(row.status)) {
            return { data: null, error: null };
          }
          if (ctx.filters.run_started_at_lt && !(row.run_started_at < ctx.filters.run_started_at_lt)) {
            return { data: null, error: null };
          }
          Object.assign(row, ctx.patch);
          return { data: { ...row }, error: null };
        }
      };
      return api;
    }
  };
}

test('two claims on the same row: exactly one wins', async () => {
  const store = { row: { id: 'c1', status: 'uploading', run_started_at: null } };
  const a = await claimCritiqueRun(makeSb(store), 'c1', { status: 'measuring' });
  const b = await claimCritiqueRun(makeSb(store), 'c1', { status: 'measuring' });
  assert.equal(a.ok, true);
  assert.equal(a.stale, false);
  assert.equal(store.row.status, 'measuring');
  assert.equal(b.ok, false);
  assert.equal(b.already_running, true);
});

test('critiquing row is not claimed', async () => {
  const nowIso = new Date().toISOString();
  const store = { row: { id: 'c1', status: 'critiquing', run_started_at: nowIso } };
  const claim = await claimCritiqueRun(makeSb(store), 'c1', { status: 'measuring' });
  assert.equal(claim.ok, false);
  assert.equal(claim.already_running, true);
  assert.equal(store.row.status, 'critiquing');
});

test('stale critiquing row older than 10 minutes can be reclaimed', async () => {
  const now = Date.now();
  const store = {
    row: {
      id: 'c1',
      status: 'critiquing',
      run_started_at: new Date(now - STALE_MS - 1000).toISOString()
    }
  };
  const claim = await claimCritiqueRun(makeSb(store), 'c1', { status: 'measuring' }, { now });
  assert.equal(claim.ok, true);
  assert.equal(claim.stale, true);
  assert.equal(store.row.status, 'measuring');
});

test('failed row can be claimed again', async () => {
  const store = { row: { id: 'c1', status: 'failed', run_started_at: new Date().toISOString() } };
  const claim = await claimCritiqueRun(makeSb(store), 'c1', { status: 'measuring' });
  assert.equal(claim.ok, true);
  assert.equal(store.row.status, 'measuring');
});

test('isStaleTimestamp is false inside the 10 minute window', () => {
  const now = Date.now();
  assert.equal(isStaleTimestamp(new Date(now - 60 * 1000).toISOString(), now), false);
  assert.equal(isStaleTimestamp(new Date(now - STALE_MS - 1).toISOString(), now), true);
  assert.equal(isStaleTimestamp(null, now), false);
});
