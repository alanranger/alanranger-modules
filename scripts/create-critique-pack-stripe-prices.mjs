/**
 * Create Stripe Products/Prices for critique packs and write price ids to credit_plans.
 *
 * Test mode first:
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/create-critique-pack-stripe-prices.mjs
 *
 * Live mode only when Alan asks:
 *   STRIPE_SECRET_KEY=sk_live_... node scripts/create-critique-pack-stripe-prices.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: false });
const require = createRequire(import.meta.url);
const { packProductName, PACK_TERMS } = require('../lib/photo-critique/packs.js');

const key = process.env.STRIPE_SECRET_KEY || '';
if (!key) {
  console.error('STRIPE_SECRET_KEY missing');
  process.exit(1);
}
if (key.startsWith('sk_live_') && process.env.ALLOW_LIVE_STRIPE !== '1') {
  console.error('Refusing live Stripe. Pass a sk_test_ key, or ALLOW_LIVE_STRIPE=1 for live.');
  process.exit(1);
}

const stripe = new Stripe(key);
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const mode = key.startsWith('sk_live_') ? 'live' : 'test';

const { data: packs, error } = await sb
  .from('credit_plans')
  .select('plan_key, credits, price_pence, stripe_price_id')
  .like('plan_key', 'critique_pack_%')
  .eq('active', true);
if (error) throw new Error(error.message);

for (const pack of packs || []) {
  const name = packProductName(pack.credits);
  const existing = await stripe.products.search({
    query: `metadata['pack_key']:'${pack.plan_key}'`,
    limit: 1
  });
  let product = existing.data[0];
  if (!product) {
    product = await stripe.products.create({
      name,
      description: PACK_TERMS,
      metadata: { pack_key: pack.plan_key, credits: String(pack.credits) }
    });
  }
  const price = await stripe.prices.create({
    product: product.id,
    currency: 'gbp',
    unit_amount: pack.price_pence,
    metadata: { pack_key: pack.plan_key, credits: String(pack.credits) }
  });
  const { error: upErr } = await sb
    .from('credit_plans')
    .update({ stripe_price_id: price.id })
    .eq('plan_key', pack.plan_key);
  if (upErr) throw new Error(upErr.message);
  console.log(mode, pack.plan_key, product.id, price.id);
}
