import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const {
  packRulesFor,
  packRulesFromRow,
  PACK_RULES_DENY
} = require('../lib/photo-critique/credits.js');
const { assertCanBuyPacks } = require('../lib/photo-critique/packs.js');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test('packRulesFromRow denies when row is missing', () => {
  assert.deepEqual(packRulesFromRow(null), PACK_RULES_DENY);
});

test('seeded rules: annual can buy and use; trial and none cannot', async () => {
  const client = sb();
  const annual = await packRulesFor(client, 'annual');
  const trial = await packRulesFor(client, 'trial');
  const none = await packRulesFor(client, 'none');
  assert.equal(annual.can_buy_packs, true);
  assert.equal(annual.can_use_packs, true);
  assert.equal(trial.can_buy_packs, false);
  assert.equal(trial.can_use_packs, false);
  assert.equal(none.can_buy_packs, false);
  assert.equal(none.can_use_packs, false);
});

test('unknown plan kind is not allowed', async () => {
  const rules = await packRulesFor(sb(), `pw-missing-${crypto.randomUUID().slice(0, 8)}`);
  assert.deepEqual(rules, PACK_RULES_DENY);
});

test('flip trial.can_buy_packs in a stub and checkout allows with no code change', () => {
  const flipped = packRulesFromRow({ can_buy_packs: true, can_use_packs: false });
  assert.equal(flipped.can_buy_packs, true);
  assert.doesNotThrow(() => assertCanBuyPacks(flipped, 'trial'));
  assert.throws(
    () => assertCanBuyPacks(PACK_RULES_DENY, 'trial'),
    (err) => err.code === 'NOT_ANNUAL' && err.status === 403
  );
});
