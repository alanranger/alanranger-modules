import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { getDefault, renderTemplate } = require('../lib/emailTemplateDefaults.js');

const STAGES = [
  'day-minus-7',
  'day-minus-1',
  'day-plus-7',
  'day-plus-20',
  'day-plus-30',
  'day-plus-60',
  'day-plus-90'
];

const ON_BLOCK = [
  '',
  '**Or monthly — £8.99 a month**',
  'Cancel anytime · no code needed',
  '',
  '[**Start monthly**](https://www.alanranger.com/academy/dashboard)'
].join('\n');

test('trial and rewind defaults include monthlyOfferBlock', () => {
  for (const key of STAGES) {
    const def = getDefault(key);
    assert.ok(def, key);
    assert.match(def.body_md, /\{\{monthlyOfferBlock\}\}/, key);
  }
});

test('monthlyOfferBlock is empty when the flag is off', () => {
  const body = renderTemplate(getDefault('day-minus-1').body_md, {
    firstName: 'Sam',
    monthlyOfferBlock: ''
  });
  assert.doesNotMatch(body, /Or monthly/);
  assert.doesNotMatch(body, /\{\{monthlyOfferBlock\}\}/);
});

test('monthlyOfferBlock inserts the monthly CTA when the flag is on', () => {
  const body = renderTemplate(getDefault('day-minus-1').body_md, {
    firstName: 'Sam',
    monthlyOfferBlock: ON_BLOCK
  });
  assert.match(body, /Or monthly — £8\.99 a month/);
  assert.match(body, /Start monthly/);
});
