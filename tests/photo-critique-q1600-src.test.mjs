import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const {
  packLedgerNote,
  packCheckoutMetadata,
  grantPackFromCheckout,
  createPackCheckoutSession
} = require('../lib/photo-critique/packs.js');
const { extractSignupSourceFromStripeObject } = require('../lib/signupSource.js');

const SNIPPET = path.join(root, 'Squarespace Snippets', 'photo-critique-online-buy-buttons.html');
const LOGIN = path.join(root, 'Squarespace Snippets', 'academy-login-squarespace-snippet-v1.html');
const HAS_STRIPE = /^sk_(test|live)_/.test(String(process.env.STRIPE_SECRET_KEY || ''));

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function throwawayAccount(client, suffix) {
  const memberstackId = `pw-q1600-${suffix}-${crypto.randomUUID().slice(0, 8)}`;
  const { data, error } = await client.from('credit_accounts').insert({
    memberstack_id: memberstackId,
    email: `${memberstackId}@example.test`
  }).select('*').single();
  assert.equal(error, null, JSON.stringify(error));
  return data;
}

async function wipe(client, accountId, memberId) {
  if (accountId) {
    await client.from('credit_ledger').delete().eq('account_id', accountId);
    await client.from('credit_accounts').delete().eq('id', accountId);
  }
  if (memberId) {
    await client.from('ms_members_cache').delete().eq('member_id', memberId);
    await client.from('academy_signup_attribution').delete().eq('member_id', memberId);
  }
}

test('buy-buttons v1.2.0 uses the same first-touch keys as login', () => {
  const buy = fs.readFileSync(SNIPPET, 'utf8');
  const login = fs.readFileSync(LOGIN, 'utf8');
  assert.match(buy, /VERSION: 1\.2\.0/);
  assert.match(buy, /data-ar-pco-buy-version="1.2.0"/);
  assert.match(buy, /arp_signup_source_v1/);
  assert.match(buy, /arp_signup_src=/);
  assert.match(login, /arp_signup_source_v1/);
  assert.match(login, /flushSignupSource/);
  assert.match(buy, /signup_source/);
  assert.match(buy, /\[data-pc-free-trial\]/);
  assert.match(buy, /pc-login-link/);
});

test('pack ledger note keeps pack key and appends src', () => {
  assert.equal(packLedgerNote('critique_pack_5', 'test-attrib-1209'), 'critique_pack_5 src=test-attrib-1209');
  assert.equal(packLedgerNote('critique_pack_5', '<script>'), 'critique_pack_5');
  assert.equal(packLedgerNote('critique_pack_5', null), 'critique_pack_5');
});

test('pack checkout metadata includes signup_source when present', () => {
  const pack = { pack_key: 'critique_pack_5', credits: 5 };
  const withSrc = packCheckoutMetadata({
    memberId: 'mem_test',
    pack,
    signupSource: 'FB-Critique-Launch',
    utmSource: 'test'
  });
  assert.equal(withSrc.signup_source, 'fb-critique-launch');
  assert.equal(withSrc.utm_source, 'test');
  assert.equal(withSrc.pack_key, 'critique_pack_5');
  assert.equal(extractSignupSourceFromStripeObject({ metadata: withSrc }), 'fb-critique-launch');
  const none = packCheckoutMetadata({ memberId: 'mem_test', pack });
  assert.equal(none.signup_source, undefined);
});

test('webhook grant stores src on the pack ledger note', async () => {
  const client = sb();
  const account = await throwawayAccount(client, 'grant');
  try {
    const sessionId = `cs_test_q1600_${crypto.randomUUID()}`;
    const granted = await grantPackFromCheckout(client, {
      id: sessionId,
      customer_email: account.email,
      metadata: {
        pack_key: 'critique_pack_5',
        memberstack_id: account.memberstack_id,
        credits: '5',
        signup_source: 'test-attrib-1209'
      }
    });
    assert.equal(granted.duplicate, false);
    assert.equal(granted.row.reason, 'pack_purchase');
    assert.equal(granted.row.note, 'critique_pack_5 src=test-attrib-1209');
  } finally {
    await wipe(client, account.id, account.memberstack_id);
  }
});

test('Ruby Buy 5 Stripe metadata has src then session is expired unpaid', { skip: !HAS_STRIPE }, async () => {
  const client = sb();
  const rubyId = 'mem_cmxg7qn7b1k9o0tntbikd3p2u';
  const checkout = await createPackCheckoutSession(client, {
    memberId: rubyId,
    email: 'ruby@alanranger.com',
    packKey: 'critique_pack_5',
    signupSource: 'test-attrib-1209b',
    utmSource: 'test'
  });
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const session = await stripe.checkout.sessions.retrieve(checkout.id);
  assert.equal(session.metadata.signup_source, 'test-attrib-1209b');
  assert.equal(session.metadata.memberstack_id, rubyId);
  assert.equal(session.metadata.pack_key, 'critique_pack_5');
  assert.notEqual(session.payment_status, 'paid');
  await stripe.checkout.sessions.expire(checkout.id);
  const shots = path.join(
    'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1600-pco-src'
  );
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(shots, 'ruby-stripe-metadata.json'), JSON.stringify({
    id: session.id,
    signup_source: session.metadata.signup_source,
    pack_key: session.metadata.pack_key,
    paid: session.payment_status,
    expired: true
  }, null, 2));
});

test('create-pack-checkout writes src onto Stripe session metadata', { skip: !HAS_STRIPE }, async () => {
  const client = sb();
  const memberId = `pw-q1600-buy-${crypto.randomUUID().slice(0, 8)}`;
  let sessionId = null;
  try {
    await client.from('ms_members_cache').upsert({
      member_id: memberId,
      email: `${memberId}@example.test`,
      plan_summary: { is_trial: true, trial_end: new Date(Date.now() + 14 * 86400000).toISOString() }
    }, { onConflict: 'member_id' });
    const checkout = await createPackCheckoutSession(client, {
      memberId,
      email: `${memberId}@example.test`,
      packKey: 'critique_pack_5',
      signupSource: 'test-attrib-1209',
      utmSource: 'test'
    });
    sessionId = checkout.id;
    assert.match(checkout.url, /checkout\.stripe\.com/);
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    assert.equal(session.metadata.signup_source, 'test-attrib-1209');
    assert.equal(session.metadata.utm_source, 'test');
    assert.equal(session.metadata.pack_key, 'critique_pack_5');
    await stripe.checkout.sessions.expire(sessionId);
  } finally {
    await wipe(client, null, memberId);
  }
});
