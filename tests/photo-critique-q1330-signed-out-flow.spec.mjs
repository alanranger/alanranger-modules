import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const MEMBER = `pw-q1330-t-${crypto.randomUUID().slice(0, 8)}`;
const snippet = fs.readFileSync(
  path.join(root, 'Squarespace Snippets', 'photo-critique-online-buy-buttons.html'),
  'utf8'
);
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1330-pco-signed-out';
fs.mkdirSync(SHOTS, { recursive: true });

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

function fixtureHtml(memberCookie, { blockLoginNav = false } = {}) {
  let cookieJs;
  if (memberCookie) {
    cookieJs = `window.$memberstackDom={getMemberCookie:function(){return Promise.resolve(${JSON.stringify(memberCookie)});}};`;
  } else {
    cookieJs = 'window.$memberstackDom={getMemberCookie:function(){return Promise.resolve(null);}};';
  }
  return `<!doctype html><html><head><meta charset="utf-8">
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#333}
.ar-pc-button{display:inline-block;margin:8px;padding:12px 18px;background:#E57200;color:#111;
font-weight:700;border:0;border-radius:8px;text-decoration:none}
</style></head><body>
<script>${cookieJs}</script>
<p id="pc-new-here-note">New here? Start with the free trial card above.</p>
<a id="pc-login-link" href="#login">Already have an account? Log in</a>
<section id="critique-packs">
  <a class="ar-pc-button" data-pack="critique_pack_5" href="#critique-packs">Buy 5</a>
  <a class="ar-pc-button" data-pack="critique_pack_12" href="#critique-packs">Buy 12</a>
  <a class="ar-pc-button" data-pack="critique_pack_25" href="#critique-packs">Buy 25</a>
</section>
${snippet}
${blockLoginNav ? '<script>window.location.assign=function(u){window.__blockedNav=String(u);};</script>' : ''}
</body></html>`;
}

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
}

test.beforeAll(async () => {
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  await wipeMember(MEMBER);
});

test('signed-out Buy 12 navigates to plain academy login', async ({ page }) => {
  await page.goto('https://example.com');
  await page.setContent(fixtureHtml(null), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pc-new-here-note')).toBeVisible();
  await expect(page.locator('#pc-login-link')).toBeVisible();
  await shot(page, 'b-snippet-signed-out-desktop.png', 1280);
  await shot(page, 'b-snippet-signed-out-390.png', 390);
  await page.locator('[data-pack="critique_pack_12"]').click();
  await page.waitForURL(/\/academy\/login/, { timeout: 15000 });
  expect(page.url()).not.toMatch(/start=trial/);
});

test('signed-out blocked navigation resets after 8s with dark message', async ({ page }) => {
  await page.goto('https://example.com');
  await page.setContent(fixtureHtml(null, { blockLoginNav: true }), { waitUntil: 'domcontentloaded' });
  await page.locator('[data-pack="critique_pack_12"]').click();
  await expect(page.locator('[data-pack="critique_pack_12"]')).toHaveText(/Opening secure checkout/i);
  await expect(page.locator('#ar-pco-pack-msg')).toHaveText(/Something went wrong — please try again/i, {
    timeout: 12000
  });
  await expect(page.locator('[data-pack="critique_pack_12"]')).toHaveText(/Buy 12/);
  const color = await page.locator('#ar-pco-pack-msg').evaluate((el) => getComputedStyle(el).color);
  expect(color).not.toMatch(/rgb\(185,\s*28,\s*28\)/);
  await shot(page, 'd-snippet-8s-reset-desktop.png', 1280);
  await shot(page, 'd-snippet-8s-reset-390.png', 390);
});

test('signed-in Buy 12 posts checkout and hides guest note', async ({ page }) => {
  const token = mintSession({ memberId: 'pw-q1330-annual', email: 'pw-q1330-annual@example.test' });
  await page.route('**/api/stripe/create-pack-checkout', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: 'https://example.com/q1330-checkout', id: 'cs_test_q1330' })
    });
  });
  await page.goto('https://example.com');
  await page.setContent(fixtureHtml(token), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pc-new-here-note')).toBeHidden();
  await expect(page.locator('#pc-login-link')).toBeHidden();
  await shot(page, 'c-snippet-signed-in-desktop.png', 1280);
  await shot(page, 'c-snippet-signed-in-390.png', 390);
  await page.locator('[data-pack="critique_pack_12"]').click();
  await page.waitForURL(/q1330-checkout/, { timeout: 15000 });
});

test('tool shows Buy a critique pack and opens pack panel', async ({ page }) => {
  const token = mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` });
  await page.route('**/api/photo-critique/list**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        allowance: {
          plan: 'annual',
          remaining: 2,
          left: 2,
          allowance: 2,
          can_buy_packs: true,
          unlimited: false
        },
        critiqued_total: 0,
        items: [],
        page: 1,
        total_pages: 1,
        total_visible: 0
      })
    });
  });
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, token);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`, {
    waitUntil: 'domcontentloaded'
  });
  await expect(page.getByRole('heading', { name: /Photo Critique/i }).first()).toBeVisible({ timeout: 60000 });
  const buy = page.getByRole('button', { name: /Buy a critique pack/i });
  await expect(buy).toBeVisible({ timeout: 30000 });
  await shot(page, 'tool-buy-link-desktop.png', 1280);
  await shot(page, 'tool-buy-link-390.png', 390);
  await buy.click();
  await expect(page.locator('[data-ar-pack-panel]')).toBeVisible({ timeout: 15000 });
  await shot(page, 'tool-pack-panel-desktop.png', 1280);
  await shot(page, 'tool-pack-panel-390.png', 390);
});

test('live marketing page GPT ids and data-pack buttons', async ({ browser }) => {
  const ctx = await browser.newContext();
  const live = await ctx.newPage();
  await live.goto('https://www.alanranger.com/photo-critique-online', {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await expect(live.locator('[data-pack="critique_pack_12"]')).toBeVisible({ timeout: 30000 });
  const ids = await live.evaluate(() => ({
    note: !!document.getElementById('pc-new-here-note'),
    login: !!document.getElementById('pc-login-link'),
    free: !!document.querySelector('[data-pc-free-trial]'),
    buyVersion: document.querySelector('[data-ar-pco-buy-version]')?.getAttribute('data-ar-pco-buy-version') || null
  }));
  fs.writeFileSync(path.join(SHOTS, 'live-gpt-ids.json'), JSON.stringify(ids, null, 2));
  await live.locator('#critique-packs').scrollIntoViewIfNeeded();
  await shot(live, 'live-packs-desktop.png', 1280);
  await shot(live, 'live-packs-390.png', 390);
  await ctx.close();
});
