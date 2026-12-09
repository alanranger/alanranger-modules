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
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');
const siteUrls = require('../lib/site-urls.js');
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1820-member-launch';
fs.mkdirSync(SHOTS, { recursive: true });

const ANNUAL = `pw-q1820-a-${crypto.randomUUID().slice(0, 8)}`;
const TRIAL = `pw-q1820-t-${crypto.randomUUID().slice(0, 8)}`;
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function tokenFor(memberId) {
  return mintSession({ memberId, email: `${memberId}@example.test`, isAdmin: false });
}

async function seedPlan(memberId, planSummary) {
  await sb().from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: planSummary
  }, { onConflict: 'member_id' });
}

function remainingEl(page) {
  return page.locator('span', { hasText: 'Remaining credits' }).locator('strong');
}

async function remainingLabel(page) {
  const el = remainingEl(page);
  await expect(el).toHaveText(/^\d+$/, { timeout: 30000 });
  return el.innerText();
}

async function shotCounts(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
}

async function wipeMember(memberId) {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', memberId);
  for (const row of rows || []) {
    await deleteCritiqueAndStorage(client, row.id);
  }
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

async function openTool(page, memberId) {
  const token = tokenFor(memberId);
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, token);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`, {
    waitUntil: 'domcontentloaded'
  });
  await expect(page.getByRole('heading', { name: /Photo Critique/i }).first()).toBeVisible({ timeout: 60000 });
}

async function runWizard(page) {
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Upload photo' }).click();
  await expect(page.getByText('Uploaded and ready.')).toBeVisible({ timeout: 120000 });
  await page.getByRole('button', { name: 'Continue to Step 4' }).click();
  await page.locator('textarea').fill('the quiet of early light on still water');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('[data-start-critique]').click();
  const pick = page.getByRole('button', { name: 'Continue with this intention' });
  try {
    await pick.waitFor({ state: 'visible', timeout: 20000 });
    const first = page.locator('button').filter({ hasText: /^1\./ }).first();
    if (await first.count()) await first.click();
    await pick.click();
  } catch (_e) {
    /* ran without a suggestion step */
  }
  await page.waitForURL(/\/tools\/photo-critique\/[0-9a-f-]{8,}/, {
    timeout: 420000,
    waitUntil: 'domcontentloaded'
  });
  await page.getByText(/The one thing holding it back|Your critique/i).first().waitFor({ timeout: 120000 });
}

test.describe.configure({ mode: 'serial', timeout: 600000 });

test.afterAll(async () => {
  await wipeMember(ANNUAL);
  await wipeMember(TRIAL);
});

test('dashboard tile 5 harness: annual and trial credit display', async ({ page }) => {
  const snippetPath = path.join(root, 'Squarespace Snippets', 'academy-do-next-strip-snippet-v2-sends-bearer-token.html');
  const raw = fs.readFileSync(snippetPath, 'utf8');
  const style = raw.slice(raw.indexOf('<style'), raw.indexOf('</style>') + 8);
  const script = raw.slice(raw.indexOf('<script>') + 8, raw.lastIndexOf('</script>'));
  const mount = async (data, shot) => {
    const flags = JSON.stringify({ harness: true, live: true, admin: false });
    const html = `<!doctype html><html><head><meta charset="utf-8">${style}</head>
<body style="margin:0;background:#0b0f14"><script>window.__arDoNextStripTest=${flags};</script>
<div id="ar-do-next-strip" class="is-ready"><div class="ar-do-next-strip__inner"><div class="ar-do-next-strip__card">
<div class="ar-do-next-strip__tiles" id="ar-do-next-tiles"></div></div></div></div><script>${script}</script></body></html>`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arMountCritiqueTileTest === 'function');
    await page.evaluate((d) => window.__arMountCritiqueTileTest({ showFive: true, data: d }), data);
    await page.screenshot({ path: path.join(SHOTS, shot), fullPage: true });
  };
  await mount({
    allowance: { plan: 'annual', remaining: 2, left: 5, allowance: 3, can_buy_packs: true },
    last: null
  }, 'tile-annual.png');
  await mount({
    allowance: { plan: 'trial', remaining: 1, left: 1, allowance: 1, annual_allowance: 2, can_buy_packs: true },
    last: null
  }, 'tile-trial.png');
});

test('launcher member, admin, and logged-out views', async ({ page }) => {
  const html = fs.readFileSync(
    path.join(root, 'Squarespace Snippets/photo-critique-launcher-code-block.html'),
    'utf8'
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('ar-pc-launch')?._arPcReady);
  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcReady);

  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcTest.setLoggedOut());
  await expect(page.getByRole('link', { name: 'Academy login' })).toBeVisible();
  await expect(page.locator('#ar-pc-launch')).not.toContainText(/Testing/i);
  await page.screenshot({ path: path.join(SHOTS, 'entry-logged-out.png') });

  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcTest.setMember());
  await expect(page.getByRole('button', { name: 'Open Photo Critique' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Critique Review (admin)' })).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'entry-member.png') });

  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcTest.setAdmin());
  await expect(page.getByRole('button', { name: 'Open Critique Review (admin)' })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'entry-admin.png') });
});

test('logged-out visitor is sent to login, not the tool', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/tools/photo-critique', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const url = page.url();
  const onTool = /\/tools\/photo-critique/.test(url) && !/alanranger\.com/.test(url);
  const onHandoff = url.includes(siteUrls.PATHS.CRITIQUE_PAGE) || url.includes(siteUrls.PATHS.ACADEMY_LOGIN);
  expect(onHandoff || !onTool || await page.getByRole('link', { name: /Log in/i }).count()).toBeTruthy();
  if (onTool) {
    await expect(page.getByRole('link', { name: /Log in/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Upload photo' })).toHaveCount(0);
  }
  await page.screenshot({ path: path.join(SHOTS, 'tool-logged-out.png') });

  await page.goto(siteUrls.CRITIQUE_PAGE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(SHOTS, 'entry-live-logged-out.png') });
  const body = await page.locator('body').innerText();
  expect(body).toMatch(/Log in|Academy login|Photo Critique/i);
});

test('annual throwaway: upload, run, credit drops, spend logged', async ({ page }) => {
  test.skip(!LIVE, 'Live AI run only against production');
  await seedPlan(ANNUAL, { plan_type: 'annual', is_paid: true, status: 'ACTIVE' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openTool(page, ANNUAL);
  const before = Number(await remainingLabel(page));
  expect(before).toBeGreaterThan(0);
  await shotCounts(page, 'annual-credits-before.png');
  await runWizard(page);
  await expect(page.getByText(/Your critique/i).first()).toBeVisible({ timeout: 30000 });
  await page.screenshot({ path: path.join(SHOTS, 'annual-result.png'), fullPage: false });
  const critiqueId = page.url().split('/').pop().split('?')[0];
  await openTool(page, ANNUAL);
  const after = Number(await remainingLabel(page));
  expect(after).toBe(before - 1);
  await shotCounts(page, 'annual-credits-after.png');
  const { data: spend } = await sb()
    .from('api_spend_log')
    .select('id, cost_gbp, critique_id')
    .eq('critique_id', critiqueId);
  expect((spend || []).length).toBeGreaterThan(0);
});

test('trial throwaway: one critique then no credits and no packs', async ({ page }) => {
  test.skip(!LIVE, 'Live AI run only against production');
  await seedPlan(TRIAL, {
    is_trial: true,
    trial_end: new Date(Date.now() + 30 * 86400000).toISOString()
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openTool(page, TRIAL);
  expect(Number(await remainingLabel(page))).toBe(1);
  await shotCounts(page, 'trial-credits-before.png');
  await runWizard(page);
  await expect(page.getByText(/Your critique/i).first()).toBeVisible({ timeout: 30000 });
  await page.screenshot({ path: path.join(SHOTS, 'trial-result.png'), fullPage: false });
  await openTool(page, TRIAL);
  expect(Number(await remainingLabel(page))).toBe(0);
  await expect(page.getByText(/trial critique is used/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Buy a critique pack/i })).toBeVisible();
  await expect(page.locator('[data-ar-pack-panel]')).toHaveCount(0);
  await shotCounts(page, 'trial-no-credits.png');
});
