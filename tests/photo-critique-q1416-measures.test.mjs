import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sha1Hex } = require('../lib/photo-critique/measure.js');

test('sha1Hex is stable for the same buffer', () => {
  const buf = Buffer.from('working-jpeg-bytes');
  assert.equal(sha1Hex(buf), sha1Hex(buf));
  assert.equal(sha1Hex(buf).length, 40);
  assert.notEqual(sha1Hex(buf), sha1Hex(Buffer.from('other')));
});
