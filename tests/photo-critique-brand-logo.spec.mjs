import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, devices } from '@playwright/test';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const brand = require('../lib/brand-logo.js');
const { mintSession } = require('../lib/photo-critique/member-auth.js');

const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
const LIVE_RESULT = process.env.PLAYWRIGHT_RESULT_ID || 'cc6f6310-36ed-4cc7-a2ec-42d49e6aa8e5';

function sessionToken() {
  return mintSession({
    memberId: LIVE ? 'mem_cmlawp8jq09ka0sqe90ya793t' : 'pw-brand-logo',
    email: LIVE ? 'info@alanranger.com' : 'pw-brand-logo@example.test',
    isAdmin: LIVE
  });
}

async function withSession(page) {
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
  }, sessionToken());
}

function logo(page) {
  return page.locator('[data-brand-logo="1"]');
}

async function assertLogo(page, expectedWidth) {
  const el = logo(page);
  await expect(el).toBeVisible();
  const box = await el.boundingBox();
  expect(Math.abs(box.width - expectedWidth)).toBeLessThanOrEqual(10);
  const opacity = await el.evaluate((node) => getComputedStyle(node).opacity);
  expect(Number(opacity)).toBeCloseTo(brand.OPACITY, 2);
  await expect(el).toHaveAttribute('href', brand.HOME_URL);
  await expect(el).toHaveAttribute('target', '_blank');
  await expect(el.locator('img').first()).toHaveAttribute('alt', brand.ALT);
  await expect(el.locator('img').nth(1)).toBeHidden();
  return box;
}

test('upload page logo is top right at 150px on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await withSession(page);
  await page.goto('/tools/photo-critique?handoff=1', { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Photo Critique Online' }).waitFor();
  const box = await assertLogo(page, brand.WIDTH_UPLOAD);
  const wrap = await page.locator('h1').evaluate((h1) => {
    const row = h1.parentElement;
    const r = row.getBoundingClientRect();
    return { right: r.right, top: r.top };
  });
  expect(Math.abs((box.x + box.width) - wrap.right)).toBeLessThanOrEqual(12);
  expect(box.y).toBeLessThan(wrap.top + 40);
});

test('upload page logo is 110px and centred on phone', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  await context.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
  }, sessionToken());
  const page = await context.newPage();
  await page.goto('/tools/photo-critique?handoff=1', { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Photo Critique Online' }).waitFor();
  const box = await assertLogo(page, brand.WIDTH_PHONE);
  const title = await page.getByRole('heading', { name: 'Photo Critique Online' }).boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(title.y + 2);
  const mid = box.x + box.width / 2;
  expect(Math.abs(mid - 390 / 2)).toBeLessThan(40);
  await context.close();
});

test('results page logo is top right at 120px on desktop', async ({ page }) => {
  test.skip(!LIVE, 'live results page after deploy');
  await page.setViewportSize({ width: 1440, height: 900 });
  await withSession(page);
  await page.goto(`/tools/photo-critique/${LIVE_RESULT}?session=${encodeURIComponent(sessionToken())}`, {
    waitUntil: 'domcontentloaded'
  });
  await page.getByText('← New critique').waitFor({ timeout: 30000 });
  const box = await assertLogo(page, brand.WIDTH_RESULTS);
  const row = await page.getByText('← New critique').evaluate((a) => {
    const r = a.parentElement.getBoundingClientRect();
    return { right: r.right, top: r.top };
  });
  expect(Math.abs((box.x + box.width) - row.right)).toBeLessThanOrEqual(12);
  expect(box.y).toBeLessThan(row.top + 40);
});
