import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { realMemberUsage30d } = require('../api/admin/critique-overview.js');

test('members using it counts unique members and their critiques', () => {
  const since30 = '2026-11-29T00:00:00.000Z';
  const isTest = (r) => r.source === 'test_batch';
  const usage = realMemberUsage30d([
    { status: 'complete', member_id: 'a', created_at: '2026-12-20T00:00:00.000Z' },
    { status: 'complete', member_id: 'a', created_at: '2026-12-21T00:00:00.000Z' },
    { status: 'complete', member_id: 'b', created_at: '2026-12-22T00:00:00.000Z' },
    { status: 'complete', member_id: 'c', created_at: '2026-12-22T00:00:00.000Z', source: 'test_batch' },
    { status: 'complete', member_id: 'd', created_at: '2026-10-01T00:00:00.000Z' },
    { status: 'pending', member_id: 'e', created_at: '2026-12-22T00:00:00.000Z' }
  ], since30, isTest);
  assert.equal(usage.members, 2);
  assert.equal(usage.critiques, 3);
});
