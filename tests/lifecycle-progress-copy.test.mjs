import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { lifecycleProgressBlock } from '../lib/lifecycle-progress-copy.js';
import { formatCouponExpiryDate } from '../lib/reengage-link.js';

const require = createRequire(import.meta.url);
const { getDefault } = require('../lib/emailTemplateDefaults.js');

const STAGES = [
  'day-minus-7',
  'day-minus-1',
  'day-plus-7',
  'day-plus-20',
  'day-plus-30',
  'day-plus-60',
  'day-plus-90'
];
const COUNTS = [0, 1, 4, 19];
const GAP_19 = '2 composition modules, 5 foundation exams and 3 composition exams';

function varsFor(n) {
  return {
    modulesOpened: n,
    badgeGapPhrase: n === 19 ? GAP_19 : '2 modules and 1 more active day',
    nextBadge: n === 19 ? 'Practitioner' : 'Foundation',
    nextModuleLabel: '#01 · Exposure (Foundation)'
  };
}

function countClause(text, clause) {
  return (String(text).match(new RegExp(clause, 'gi')) || []).length;
}

for (const stage of STAGES) {
  for (const n of COUNTS) {
    test(`${stage} × ${n} modules: no repeated clause, expected shape`, () => {
      const v = varsFor(n);
      const block = lifecycleProgressBlock(stage, v);
      const body = String(getDefault(stage).body_md).replaceAll('{{lifecycleProgressBlock}}', block);

      assert.equal(countClause(body, 'so you were well underway'), stage === 'day-plus-7' && n > 0 ? 1 : 0);
      assert.equal(countClause(body, "hadn't opened a module yet"), n === 0 ? 1 : 0);
      assert.doesNotMatch(block, /0 modules/);
      assert.doesNotMatch(block, /\b1 modules\b/);

      if (n === 0) {
        assert.match(block, /hadn't opened a module yet/i);
      }
      if (n === 1) {
        assert.match(block, /\b1 module\b/);
      }
      if (stage === 'day-plus-7' && n > 0) {
        assert.match(block, /You'd opened/);
        assert.match(block, /which had you/);
        assert.match(block, /so you were well underway/);
      }
      if (stage === 'day-plus-7' && n === 19) {
        assert.match(
          block,
          /You'd opened \*\*19 modules\*\*, which had you \*\*2 composition modules, 5 foundation exams and 3 composition exams\*\* from your \*\*Practitioner\*\* badge — so you were well underway/
        );
      }
    });
  }
}

test('coupon expiry includes calendar year', () => {
  const sendMs = Date.UTC(2027, 2, 6, 12, 0, 0);
  const formatted = formatCouponExpiryDate(sendMs, 7);
  assert.match(formatted, /2027/);
});
