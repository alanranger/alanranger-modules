/**
 * Patch Stripe Product descriptions for the three critique packs.
 * Does not create Prices. Keep existing Price IDs.
 *
 *   ALLOW_LIVE_STRIPE=1 node scripts/update-critique-pack-stripe-copy.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { PACK_TERMS } = require('../lib/photo-critique/packs.js');

const key = process.env.STRIPE_SECRET_KEY || '';
if (!key) {
  console.error('STRIPE_SECRET_KEY missing');
  process.exit(1);
}
if (key.startsWith('sk_live_') && process.env.ALLOW_LIVE_STRIPE !== '1') {
  console.error('Refusing live Stripe. Pass ALLOW_LIVE_STRIPE=1.');
  process.exit(1);
}

const stripe = new Stripe(key);
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const mode = key.startsWith('sk_live_') ? 'live' : 'test';

const { data: packs, error } = await sb
  .from('credit_plans')
  .select('plan_key, credits, stripe_price_id')
  .like('plan_key', 'critique_pack_%')
  .eq('active', true);
if (error) throw new Error(error.message);

for (const pack of packs || []) {
  const existing = await stripe.products.search({
    query: `metadata['pack_key']:'${pack.plan_key}'`,
    limit: 1
  });
  let product = existing.data[0];
  if (!product && pack.stripe_price_id) {
    const price = await stripe.prices.retrieve(pack.stripe_price_id);
    if (price.product) product = await stripe.products.retrieve(String(price.product));
  }
  if (!product) {
    console.error('no product for', pack.plan_key);
    process.exit(1);
  }
  const updated = await stripe.products.update(product.id, { description: PACK_TERMS });
  console.log(mode, pack.plan_key, updated.id, (updated.description || '').slice(0, 80));
}
