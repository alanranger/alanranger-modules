import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPollRunResponse, rowFromGet } from '../lib/photo-critique/client-run-wait.js';

test('poll after network drop, 409 already_running, or gateway timeout', () => {
  assert.equal(shouldPollRunResponse(undefined, {}, new Error('timeout')), true);
  assert.equal(shouldPollRunResponse(409, { already_running: true }, null), true);
  assert.equal(shouldPollRunResponse(504, { error: 'Gateway Timeout' }, null), true);
  assert.equal(shouldPollRunResponse(502, {}, null), true);
  assert.equal(shouldPollRunResponse(500, { error: 'boom', retryable: true }, null), false);
  assert.equal(shouldPollRunResponse(200, { status: 'complete' }, null), false);
});

test('GET /api/photo-critique/:id wraps the row as critique', () => {
  assert.equal(rowFromGet({ critique: { status: 'complete' } }).status, 'complete');
  assert.equal(rowFromGet({ status: 'failed' }).status, 'failed');
});
