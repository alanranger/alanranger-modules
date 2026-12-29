import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { getDefault } = require('../lib/emailTemplateDefaults.js');
const { buildMonthlyOfferBlock } = require('../lib/monthly-offer-block.js');
const { htmlFromMarkdown } = require('../lib/emailHtml.js');
const { buildPersonalMonthlyUrl } = require('../lib/reengage-link.js');

const STAGES = [
  'day-minus-7',
  'day-minus-1',
  'day-plus-7',
  'day-plus-20',
  'day-plus-30',
  'day-plus-60',
  'day-plus-90'
];

test('trial and rewind defaults include monthly checkout and critiques', () => {
  for (const key of STAGES) {
    const def = getDefault(key);
    assert.ok(def, key);
    assert.match(def.body_md, /\{\{monthlyCheckoutUrl\}\}/, key);
    assert.match(def.body_md, /critique/i, key);
  }
});

test('trial defaults present monthly and annual together', () => {
  const body = getDefault('day-minus-7').body_md;
  assert.match(body, /Choose a membership:/);
  assert.match(body, /£\{\{monthlyGbp\}\} a month/);
});

test('SAVE20 / REWIND CTA mentions monthly next to the discounted year', () => {
  const body = getDefault('day-plus-7').body_md;
  assert.match(body, /or \*\*£\{\{monthlyGbp\}\} a month\*\*, cancel anytime/);
});

test('rewind defaults use a markdown Unsubscribe link', () => {
  for (const key of ['day-plus-20', 'day-plus-30', 'day-plus-60', 'day-plus-90']) {
    const html = htmlFromMarkdown(getDefault(key).body_md.replace('{{unsubUrl}}', 'https://example.com/unsub'));
    assert.match(html, /<a href="https:\/\/example.com\/unsub">Unsubscribe<\/a>/, key);
  }
});

test('monthlyOfferBlock is empty when the flag is off', () => {
  assert.equal(buildMonthlyOfferBlock({ enabled: false, checkoutUrl: 'https://x' }), '');
});

test('monthlyOfferBlock Start monthly uses the checkout URL', () => {
  const block = buildMonthlyOfferBlock({
    enabled: true,
    checkoutUrl: 'https://alanranger-modules.vercel.app/api/academy/reengage-checkout?t=abc&plan=monthly'
  });
  assert.match(block, /Start monthly/);
  assert.match(block, /plan=monthly/);
  assert.doesNotMatch(block, /\/academy\/dashboard(?!\?plan=monthly)/);
});

test('monthly checkout URL falls back to dashboard plan=monthly without a signing secret', () => {
  const prev = process.env.REENGAGE_LINK_SECRET;
  const prev2 = process.env.ORPHANED_WEBHOOK_SECRET;
  process.env.REENGAGE_LINK_SECRET = '';
  process.env.ORPHANED_WEBHOOK_SECRET = '';
  try {
    const url = buildPersonalMonthlyUrl('mem_x', 'a@b.c');
    assert.match(url, /\/academy\/dashboard\?plan=monthly/);
  } finally {
    process.env.REENGAGE_LINK_SECRET = prev;
    process.env.ORPHANED_WEBHOOK_SECRET = prev2;
  }
});
