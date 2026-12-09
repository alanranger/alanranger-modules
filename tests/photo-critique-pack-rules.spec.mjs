import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');

const ANNUAL = `pw-q2325-a-${crypto.randomUUID().slice(0, 8)}`;
const TRIAL = `pw-q2325-t-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_ANNUAL = `pw-q2350-adm-${crypto.randomUUID().slice(0, 8)}`;
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2350-admin-pack-buy'
);

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function tokenFor(memberId, isAdmin = false) {
  return mintSession({ memberId, email: `${memberId}@example.test`, isAdmin });
}

async function seedPlan(memberId, planSummary, { spendMonthly = false } = {}) {
  const client = sb();
  await client.from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: planSummary
  }, { onConflict: 'member_id' });
  if (!spendMonthly) return;
  const { data: account } = await client.from('credit_accounts').upsert({
    memberstack_id: memberId,
    email: `${memberId}@example.test`
  }, { onConflict: 'memberstack_id' }).select('*').single();
  const { ensureGrantForPlan, resolveMemberPlan } = require('../lib/photo-critique/credits.js');
  const plan = await resolveMemberPlan(client, memberId);
  await ensureGrantForPlan(client, account, plan);
  const monthly = await client.from('credit_ledger').select('id, delta')
    .eq('account_id', account.id).eq('reason', 'monthly_allowance');
  const grantTotal = (monthly.data || []).reduce((s, r) => s + r.delta, 0);
  for (let i = 0; i < grantTotal; i += 1) {
    await client.rpc('credit_spend_for_critique', {
      p_account_id: account.id,
      p_critique_id: `pw-spend-${memberId}-${i}-${crypto.randomUUID().slice(0, 6)}`,
      p_created_by: 'pack-rules-spec',
      p_allow_packs: true
    });
  }
}

async function wipeMember(memberId) {
  const client = sb();
  const { data: account } = await client
    .from('credit_accounts')
    .select('id')
    .eq('memberstack_id', memberId)
    .maybeSingle();
  if (account?.id) {
    await client.from('credit_ledger').delete().eq('account_id', account.id);
    await client.from('credit_accounts').delete().eq('id', account.id);
  }
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
}

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  await seedPlan(ANNUAL, { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }, { spendMonthly: true });
  await seedPlan(ADMIN_ANNUAL, { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }, { spendMonthly: true });
  await seedPlan(TRIAL, {
    is_trial: true,
    trial_end: new Date(Date.now() + 30 * 86400000).toISOString()
  });
});

test.afterAll(async () => {
  await wipeMember(ANNUAL);
  await wipeMember(ADMIN_ANNUAL);
  await wipeMember(TRIAL);
});

test('annual member reaches Stripe checkout at £12 and trial can open buy panel via packs=1', async ({ page }) => {
  await page.goto(`/tools/photo-critique?packs=1&session=${encodeURIComponent(tokenFor(ANNUAL))}`);
  await expect(page.getByRole('button', { name: /Buy 5 critiques/i })).toBeVisible({ timeout: 60000 });
  await page.screenshot({ path: path.join(shots, 'annual-buy-panel.png'), fullPage: true });
  await page.getByRole('button', { name: /Buy 5 critiques/i }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 90000 });
  await page.waitForLoadState('domcontentloaded');
  const stripeText = await page.locator('body').innerText();
  expect(stripeText).toMatch(/12\.00|£12/);
  expect(stripeText).toMatch(/Photo Critique Pack: 5 critiques/i);
  await page.screenshot({ path: path.join(shots, 'stripe-checkout-12.png'), fullPage: true });

  await page.goto(`/tools/photo-critique?packs=1&session=${encodeURIComponent(tokenFor(TRIAL))}`);
  await expect(page.locator('h1')).toContainText(/Photo Critique/i, { timeout: 60000 });
  await expect(page.getByRole('button', { name: /Buy 5 critiques/i })).toBeVisible({ timeout: 60000 });
  await page.screenshot({ path: path.join(shots, 'trial-buy-panel.png'), fullPage: true });
});

test('unlimited admin on annual plan opens buy panel and reaches Stripe at £12', async ({ page }) => {
  await page.goto(`/tools/photo-critique?packs=1&session=${encodeURIComponent(tokenFor(ADMIN_ANNUAL, true))}`);
  await expect(page.getByRole('button', { name: /Buy 5 critiques/i })).toBeVisible({ timeout: 60000 });
  await page.screenshot({ path: path.join(shots, 'admin-annual-buy-panel.png'), fullPage: true });
  await page.getByRole('button', { name: /Buy 5 critiques/i }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 90000 });
  await page.waitForLoadState('domcontentloaded');
  const stripeText = await page.locator('body').innerText();
  expect(stripeText).toMatch(/12\.00|£12/);
  await page.screenshot({ path: path.join(shots, 'admin-stripe-checkout-12.png'), fullPage: true });
});
