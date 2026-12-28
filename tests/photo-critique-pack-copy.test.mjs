import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { packFirstCopy, usedMonthCopy, usedOutCopy, monthlyCount } = require(path.join(root, 'lib/photo-critique/pack-copy.js'));

test('allowance 2 names two free monthly critiques', () => {
  const a = { allowance: 2 };
  assert.equal(monthlyCount(a), 2);
  assert.equal(
    packFirstCopy(a),
    "If you're an Academy member, your free monthly critiques are always used first, then your pack critiques."
  );
  assert.equal(usedMonthCopy(a, 'December'), "You've used your 2 critiques for December.");
});

test('null or unlimited uses the no-number wording', () => {
  const none = "If you're an Academy member, your free monthly critiques are always used first, then your pack critiques.";
  assert.equal(packFirstCopy({ allowance: null }), none);
  assert.equal(packFirstCopy({ unlimited: true, allowance: null }), none);
  assert.equal(packFirstCopy({ unlimited: true, allowance: 0 }), none);
  assert.equal(packFirstCopy(undefined), none);
  assert.equal(usedMonthCopy({ unlimited: true }, 'December'), "You've used your free critiques for December.");
  assert.equal(usedMonthCopy({ allowance: null }, 'December'), "You've used your free critiques for December.");
});

test('demo used-up copy is not monthly member wording', () => {
  assert.equal(usedOutCopy({ allowance: null }, 'December', true), "You've used your demo photos.");
  assert.equal(usedOutCopy({ allowance: 2 }, 'December', false), "You've used your 2 critiques for December.");
});

test('Your 0 never appears', () => {
  const samples = [
    packFirstCopy({ allowance: 0 }),
    packFirstCopy({ allowance: null }),
    packFirstCopy({ unlimited: true }),
    packFirstCopy({ allowance: '0' }),
    usedMonthCopy({ allowance: 0 }, 'December'),
    usedMonthCopy({ unlimited: true, allowance: 0 }, 'December')
  ];
  for (const text of samples) {
    assert.equal(text.includes('Your 0'), false, text);
    assert.equal(/You've used your 0 /.test(text), false, text);
  }
});
