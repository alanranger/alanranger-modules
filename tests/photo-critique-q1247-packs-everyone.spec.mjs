import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import Stripe from 'stripe';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { PATHS } = require('../lib/site-urls.js');
const snippet = fs.readFileSync(
  path.join(root, 'Squarespace Snippets', 'photo-critique-online-buy-buttons.html'),
  'utf8'
);
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1247-packs-everyone';
fs.mkdirSync(SHOTS, { recursive: true });

const TEST_STRIPE = String(process.env.STRIPE_SECRET_KEY || '').startsWith('sk_test_');
const ANNUAL = `pw-q1247-a-${crypto.randomUUID().slice(0, 8)}`;

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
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

function fixtureHtml(memberCookie) {
  const cookieJs = memberCookie
    ? `window.$memberstackDom={getMemberCookie:function(){return Promise.resolve(${JSON.stringify(memberCookie)});}};`
    : `window.$memberstackDom={getMemberCookie:function(){return Promise.resolve(null);}};`;
  return `<!doctype html><html><head><meta charset="utf-8">
<style>
.ar-pc-button{display:inline-block;margin:8px;padding:12px 18px;background:#E57200;color:#111;
font-family:Arial,Helvetica,sans-serif;font-weight:700;border:0;border-radius:8px;text-decoration:none}
</style></head><body>
<script>${cookieJs}</script>
<p id="pc-new-here-note">New here? Start with the free trial card above.</p>
<a id="pc-login-link" href="#login" data-ms-modal="login">Already have an account? Log in</a>
<section id="critique-packs">
  <a class="ar-pc-button" data-pack="critique_pack_5" href="#critique-packs">Buy 5</a>
  <a class="ar-pc-button" data-pack="critique_pack_12" href="#critique-packs">Buy 12</a>
  <a class="ar-pc-button" data-pack="critique_pack_25" href="#critique-packs">Buy 25</a>
</section>
${snippet}
</body></html>`;
}

test.beforeAll(async () => {
  await sb().from('ms_members_cache').upsert({
    member_id: ANNUAL,
    email: `${ANNUAL}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  await wipeMember(ANNUAL);
});

test('signed-in annual Buy 12 creates Stripe test session with pack metadata', async ({ request }) => {
  test.skip(!TEST_STRIPE, 'STRIPE_SECRET_KEY is not sk_test_');
  const token = mintSession({ memberId: ANNUAL, email: `${ANNUAL}@example.test` });
  const res = await request.post('/api/stripe/create-pack-checkout', {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    data: { pack_key: 'critique_pack_12' }
  });
  const body = await res.json();
  expect(res.ok(), JSON.stringify(body)).toBeTruthy();
  expect(body.url).toMatch(/checkout\.stripe\.com/);
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const session = await stripe.checkout.sessions.retrieve(body.id);
  expect(session.metadata.pack_key).toBe('critique_pack_12');
  expect(session.metadata.memberstack_id).toBe(ANNUAL);
  expect(session.metadata.credits).toBe('12');
  expect(session.success_url).toContain(PATHS.CRITIQUE_TOOL);
  expect(session.success_url).not.toContain(PATHS.CRITIQUE_PAGE);
  expect(decodeURIComponent(session.success_url)).toMatch(/pack=ok/);
});

test('signed-out Buy 12 goes to academy login without start=trial', async ({ page }) => {
  await page.goto('https://example.com');
  await page.evaluate(() => sessionStorage.clear());
  await page.setContent(fixtureHtml(null), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pc-new-here-note')).toBeVisible();
  await expect(page.locator('#pc-login-link')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: path.join(SHOTS, 'snippet-signed-out-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(SHOTS, 'snippet-signed-out-390.png'), fullPage: true });
  await page.locator('[data-pack="critique_pack_12"]').click();
  await page.waitForURL(/\/academy\/login/, { timeout: 15000 });
  expect(page.url()).not.toMatch(/start=trial/);
  expect(await page.evaluate(() => sessionStorage.getItem('ar_pco_pending_pack_key'))).toBeNull();
});

test('signed-in Buy 12 posts create-pack-checkout and does not open signup', async ({ page }) => {
  const token = mintSession({ memberId: ANNUAL, email: `${ANNUAL}@example.test` });
  await page.route('**/api/stripe/create-pack-checkout', async (route) => {
    const posted = route.request().postDataJSON();
    expect(posted.pack_key).toBe('critique_pack_12');
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: 'https://example.com/q1247-checkout', id: 'cs_test_q1247' })
    });
  });
  await page.goto('https://example.com');
  await page.evaluate(() => sessionStorage.clear());
  await page.setContent(fixtureHtml(token), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pc-new-here-note')).toBeHidden();
  await expect(page.locator('#pc-login-link')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: path.join(SHOTS, 'snippet-signed-in-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(SHOTS, 'snippet-signed-in-390.png'), fullPage: true });
  await page.locator('[data-pack="critique_pack_12"]').click();
  await page.waitForURL(/q1247-checkout/, { timeout: 15000 });
});

test('live marketing page still has the three data-pack buttons', async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const live = await ctx.newPage();
  await live.goto('https://www.alanranger.com/photo-critique-online', {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await expect(live.locator('[data-pack="critique_pack_5"]')).toBeVisible({ timeout: 30000 });
  await expect(live.locator('[data-pack="critique_pack_12"]')).toBeVisible();
  await expect(live.locator('[data-pack="critique_pack_25"]')).toBeVisible();
  await live.setViewportSize({ width: 1280, height: 900 });
  await live.locator('#critique-packs').scrollIntoViewIfNeeded();
  await live.screenshot({ path: path.join(SHOTS, 'live-signed-out-desktop.png') });
  await live.setViewportSize({ width: 390, height: 844 });
  await live.locator('#critique-packs').scrollIntoViewIfNeeded();
  await live.screenshot({ path: path.join(SHOTS, 'live-signed-out-390.png') });
  await ctx.close();
});
