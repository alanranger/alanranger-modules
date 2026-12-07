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

const ANNUAL = `pw-q0030-a-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN = `pw-q0030-adm-${crypto.randomUUID().slice(0, 8)}`;
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0030-pack-panel'
);

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function tokenFor(memberId, isAdmin = false) {
  return mintSession({ memberId, email: `${memberId}@example.test`, isAdmin });
}

async function seedAnnual(memberId) {
  await sb().from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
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

async function textStyle(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { fontSize: s.fontSize, lineHeight: s.lineHeight, color: s.color };
  });
}

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  await seedAnnual(ANNUAL);
  await seedAnnual(ADMIN);
});

test.afterAll(async () => {
  await wipeMember(ANNUAL);
  await wipeMember(ADMIN);
});

test('pack terms match Step 1 body text and never say Your 0', async ({ page }) => {
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(tokenFor(ANNUAL))}`);
  await expect(page.getByText('Step 1:')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('[data-ar-step-help]')).toBeVisible();
  const step = await textStyle(page, '[data-ar-step-help]');

  await page.goto(`/tools/photo-critique?packs=1&session=${encodeURIComponent(tokenFor(ANNUAL))}`);
  await expect(page.locator('[data-ar-pack-terms] li').first()).toBeVisible({ timeout: 60000 });
  const terms = await textStyle(page, '[data-ar-pack-terms] li');
  const alt = await textStyle(page, '[data-ar-pack-alt]');
  expect(terms.fontSize).toBe(step.fontSize);
  expect(terms.lineHeight).toBe(step.lineHeight);
  expect(terms.color).toBe(step.color);
  expect(alt.fontSize).toBe(step.fontSize);
  expect(alt.lineHeight).toBe(step.lineHeight);
  expect(alt.color).toBe(step.color);

  await page.goto(`/tools/photo-critique?packs=1&session=${encodeURIComponent(tokenFor(ADMIN, true))}`);
  await expect(page.locator('[data-ar-pack-panel]')).toBeVisible({ timeout: 60000 });
  const body = await page.locator('[data-ar-pack-panel]').innerText();
  expect(body).not.toMatch(/Your 0/);
  await page.screenshot({ path: path.join(shots, 'pack-panel.png'), fullPage: true });
});
