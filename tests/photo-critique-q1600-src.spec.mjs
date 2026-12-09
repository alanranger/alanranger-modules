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
const snippet = fs.readFileSync(
  path.join(root, 'Squarespace Snippets', 'photo-critique-online-buy-buttons.html'),
  'utf8'
);
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1600-pco-src';
fs.mkdirSync(SHOTS, { recursive: true });

const SRC = 'test-attrib-1209';
const MEMBER = `pw-q1600-ui-${crypto.randomUUID().slice(0, 8)}`;

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function fixtureHtml(memberCookie) {
  const cookieJs = memberCookie
    ? `window.$memberstackDom={getMemberCookie:function(){return Promise.resolve(${JSON.stringify(memberCookie)});}};`
    : 'window.$memberstackDom={getMemberCookie:function(){return Promise.resolve(null);}};';
  return `<!doctype html><html><head><meta charset="utf-8">
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#333}
.ar-pc-button{display:inline-block;margin:8px;padding:12px 18px;background:#E57200;color:#111;
font-weight:700;border:0;border-radius:8px;text-decoration:none}
</style></head><body>
<script>${cookieJs}</script>
<a data-pc-free-trial href="/academy/login?start=trial">Start your free trial</a>
<p id="pc-new-here-note">New here? Start with the free trial card above.</p>
<a id="pc-login-link" href="#login">Already have an account? Log in</a>
<section id="critique-packs">
  <a class="ar-pc-button" data-pack="critique_pack_5" href="#critique-packs">Buy 5</a>
  <a class="ar-pc-button" data-pack="critique_pack_12" href="#critique-packs">Buy 12</a>
</section>
${snippet}
</body></html>`;
}

async function openAttributed(page, src, html) {
  await page.route('https://www.alanranger.com/photo-critique-online**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: html });
  });
  await page.goto(
    `https://www.alanranger.com/photo-critique-online?src=${src}&utm_source=test`,
    { waitUntil: 'domcontentloaded' }
  );
}

test.beforeAll(async () => {
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { is_trial: true, trial_end: new Date(Date.now() + 14 * 86400000).toISOString() }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  const client = sb();
  const { data: account } = await client
    .from('credit_accounts')
    .select('id')
    .eq('memberstack_id', MEMBER)
    .maybeSingle();
  if (account?.id) {
    await client.from('credit_ledger').delete().eq('account_id', account.id);
    await client.from('credit_accounts').delete().eq('id', account.id);
  }
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
  await client.from('academy_signup_attribution').delete().eq('member_id', MEMBER);
});

test('landing with src captures storage and outgoing URLs', async ({ page }) => {
  await openAttributed(page, SRC, fixtureHtml(null));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('arp_signup_source_v1') || 'null'));
  expect(stored?.src).toBe(SRC);
  expect(stored?.utm_source).toBe('test');
  const freeHref = await page.locator('[data-pc-free-trial]').getAttribute('href');
  expect(freeHref).toContain('start=trial');
  expect(freeHref).toContain(`src=${SRC}`);
  expect(freeHref).toContain('utm_source=test');
  const loginHref = await page.locator('#pc-login-link').getAttribute('href');
  expect(loginHref).toContain('/academy/login');
  expect(loginHref).toContain(`src=${SRC}`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: path.join(SHOTS, 'guest-src-1440.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(SHOTS, 'guest-src-390.png'), fullPage: true });
});

test('first-touch src is not overwritten by a later landing', async ({ page }) => {
  await openAttributed(page, SRC, fixtureHtml(null));
  await openAttributed(page, 'later-src-should-lose', fixtureHtml(null));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('arp_signup_source_v1') || 'null'));
  expect(stored?.src).toBe(SRC);
});

test('signed-out Buy 5 redirect carries src and not start=trial', async ({ page }) => {
  await openAttributed(page, SRC, fixtureHtml(null));
  await page.locator('[data-pack="critique_pack_5"]').click();
  await page.waitForURL(/\/academy\/login/, { timeout: 15000 });
  const url = page.url();
  expect(url).toContain(`src=${SRC}`);
  expect(url).toContain('utm_source=test');
  expect(url).not.toMatch(/start=trial/);
});

test('signed-in Buy 5 posts stored src on checkout', async ({ page }) => {
  const token = mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` });
  let posted = null;
  await page.route('**/api/stripe/create-pack-checkout', async (route) => {
    posted = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: 'https://example.com/q1600-checkout', id: 'cs_test_q1600' })
    });
  });
  await openAttributed(page, SRC, fixtureHtml(token));
  await page.locator('[data-pack="critique_pack_5"]').click();
  await page.waitForURL(/q1600-checkout/, { timeout: 15000 });
  expect(posted.pack_key).toBe('critique_pack_5');
  expect(posted.signup_source).toBe(SRC);
  expect(posted.utm_source).toBe('test');
});

test('live marketing Free card still has no src until snippet paste', async ({ browser }) => {
  const ctx = await browser.newContext();
  const live = await ctx.newPage();
  await live.goto(`https://www.alanranger.com/photo-critique-online?src=${SRC}&utm_source=test`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  const version = await live.locator('[data-ar-pco-buy-version]').getAttribute('data-ar-pco-buy-version');
  const freeHref = await live.locator('[data-pc-free-trial]').getAttribute('href');
  await live.setViewportSize({ width: 1440, height: 900 });
  await live.screenshot({ path: path.join(SHOTS, 'live-before-paste-1440.png'), fullPage: true });
  fs.writeFileSync(
    path.join(SHOTS, 'live-before-paste.json'),
    JSON.stringify({ version, freeHref }, null, 2)
  );
  await ctx.close();
  if (version === '1.2.0') {
    expect(freeHref || '').toContain(`src=${SRC}`);
  } else {
    expect(freeHref || '').not.toContain(`src=${SRC}`);
  }
});
