import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { membershipCritiqueCopy, tile5SubText } = require('../lib/photo-critique/critique-copy.js');

const BUY = 'https://www.alanranger.com/academy/photo-critique-review?return=https%3A%2F%2Falanranger-modules.vercel.app%2Ftools%2Fphoto-critique%3Fbuy%3D1';

const RUBY = {
  plan: 'trial',
  left: 6,
  remaining: 1,
  monthly_left: 1,
  purchased_left: 5,
  allowance: 1,
  annual_allowance: 2,
  pack_expires_label: '9 Dec 2027'
};

test('membership line: free only trial and annual', () => {
  const trial = membershipCritiqueCopy({
    plan: 'trial', left: 1, monthly_left: 1, remaining: 1, purchased_left: 0, allowance: 1
  });
  assert.equal(trial.text, '1 of 1 left in your trial');
  assert.equal(trial.linkLabel, undefined);
  const annual = membershipCritiqueCopy({
    plan: 'annual', left: 2, monthly_left: 2, remaining: 2, purchased_left: 0, allowance: 2
  });
  assert.equal(annual.text, '2 of 2 left this month');
});

test('membership line: free + packs (Ruby)', () => {
  const copy = membershipCritiqueCopy(RUBY);
  assert.equal(copy.text, '6 left — 1 free (trial) + 5 from your packs');
});

test('membership line: annual + packs', () => {
  const copy = membershipCritiqueCopy({
    plan: 'annual', left: 7, monthly_left: 2, remaining: 2, purchased_left: 5, allowance: 2
  });
  assert.equal(copy.text, '7 left — 2 free this month + 5 from your packs');
});

test('membership line: packs only none/lapsed', () => {
  const copy = membershipCritiqueCopy({
    plan: 'none', left: 5, monthly_left: 0, remaining: 0, purchased_left: 5, allowance: 0,
    pack_expires_label: '9 Dec 2027'
  });
  assert.equal(copy.text, '5 left from your packs (use by 9 Dec 2027)');
});

test('membership line: nothing left links to buy a pack', () => {
  const copy = membershipCritiqueCopy({
    plan: 'trial', left: 0, monthly_left: 0, remaining: 0, purchased_left: 0, allowance: 1
  }, BUY);
  assert.equal(copy.text, '0 left — ');
  assert.equal(copy.linkLabel, 'buy a pack');
  assert.equal(copy.linkHref, BUY);
});

test('tile 5 sub-text cases', () => {
  assert.equal(tile5SubText(RUBY), '1 free trial critique · 5 from your packs');
  assert.equal(tile5SubText({
    plan: 'trial', left: 1, monthly_left: 1, remaining: 1, purchased_left: 0, allowance: 1, annual_allowance: 2
  }), '1 free trial critique');
  assert.equal(tile5SubText({
    plan: 'annual', left: 2, monthly_left: 2, remaining: 2, purchased_left: 0, allowance: 2, annual_allowance: 2
  }), '2 free this month');
  assert.equal(tile5SubText({
    plan: 'annual', left: 7, monthly_left: 2, remaining: 2, purchased_left: 5, allowance: 2, annual_allowance: 2
  }), '2 free this month · 5 from your packs');
  assert.equal(tile5SubText({
    plan: 'none', left: 5, monthly_left: 0, remaining: 0, purchased_left: 5, allowance: 0
  }), '5 from your packs');
  assert.equal(tile5SubText({
    plan: 'trial', left: 0, monthly_left: 0, remaining: 0, purchased_left: 0, allowance: 1, annual_allowance: 2
  }), 'Annual members get 2 critiques a month');
  assert.equal(tile5SubText({
    plan: 'none', left: 0, monthly_left: 0, remaining: 0, purchased_left: 0, allowance: 0, annual_allowance: 2
  }), 'Annual members get 2 critiques a month');
});
