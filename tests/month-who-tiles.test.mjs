import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { whoBuckets } = require('../lib/photo-critique/month-who-tiles.js');

test('Total equals Tests/Admin + Clients for count and cost', () => {
  const w = whoBuckets(59, 0, 13.5083, 0);
  assert.equal(w.tests.reviews, 59);
  assert.equal(w.clients.reviews, 0);
  assert.equal(w.total.reviews, 59);
  assert.equal(w.total.cost_gbp_incl_vat, w.tests.cost_gbp_incl_vat + w.clients.cost_gbp_incl_vat);
  assert.equal(w.clients.avg_gbp_incl_vat, null);
  assert.ok(w.tests.avg_gbp_incl_vat > 0);
});
