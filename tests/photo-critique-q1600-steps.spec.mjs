import fs from 'node:fs';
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
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1600-steps';
fs.mkdirSync(SHOTS, { recursive: true });

function sessionToken() {
  return mintSession({
    memberId: 'pw-q1600-steps',
    email: 'pw-q1600-steps@example.test',
    isAdmin: true
  });
}

const ALLOWANCE = {
  unlimited: true,
  remaining: 99,
  left: 99,
  plan: 'admin',
  can_buy_packs: false
};

async function stubApis(page) {
  if (LIVE) return;
  const list = {
    allowance: ALLOWANCE,
    critiqued_total: 0,
    items: [],
    page: 1,
    total_pages: 1,
    total_visible: 0
  };
  await page.route('**/api/photo-critique/list**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) })
  );
  const kinds = ['working', 'thumb', ...Array.from({ length: 9 }, (_, i) => `crop_${i}`)];
  await page.route('**/api/photo-critique/upload-urls', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        critique_id: '00000000-0000-0000-0000-000000000160',
        uploads: kinds.map((kind) => ({ kind, signedUrl: '/__q1600-put', token: 't' })),
        allowance: ALLOWANCE
      })
    })
  );
  await page.route('**/__q1600-put**', (route) => route.fulfill({ status: 200, body: '' }));
}

async function withSession(page) {
  await stubApis(page);
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, sessionToken());
}

function step(page, n) {
  return page.locator(`[data-step="${n}"]`);
}

async function assertModes(page, map) {
  for (const [n, mode] of Object.entries(map)) {
    await expect(step(page, n)).toHaveAttribute('data-step-mode', mode);
  }
}

async function assertHeadingWeights(page) {
  const weights = await page.locator('[data-step-heading="1"]').evaluateAll((els) =>
    els.map((el) => Number(getComputedStyle(el).fontWeight) || 0)
  );
  expect(weights.length).toBeGreaterThan(0);
  for (const w of weights) expect(w).toBeLessThanOrEqual(700);
}

test('upload wizard highlights the current step and resets on change photo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await withSession(page);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(sessionToken())}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Step 1:')).toBeVisible({ timeout: 60000 });
  await expect(step(page, '1')).toHaveAttribute('data-step-mode', 'current');
  await assertModes(page, { 1: 'current', 2: 'next', 3: 'later', 4: 'later', 5: 'later' });
  await expect(step(page, '1').getByText('YOU ARE HERE')).toBeVisible();
  await expect(step(page, '1')).toBeInViewport();
  await expect(page.getByRole('heading', { name: 'Your work stays yours' })).toBeVisible();
  await assertHeadingWeights(page);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-state-1.png'), fullPage: true });

  await page.locator('input[type="file"]').setInputFiles(fixture);
  await expect(step(page, '2')).toHaveAttribute('data-step-mode', 'current');
  await expect(step(page, '1')).toHaveAttribute('data-step-mode', 'done');
  await expect(step(page, '1')).toContainText('sample.jpg');
  await expect(step(page, '2')).toBeInViewport();

  await page.getByRole('button', { name: 'Upload photo' }).click();
  await expect(step(page, '3')).toHaveAttribute('data-step-mode', 'current', { timeout: 120000 });
  await expect(step(page, '1')).toHaveAttribute('data-step-mode', 'done');
  await expect(step(page, '2')).toHaveAttribute('data-step-mode', 'done');
  await expect(step(page, '2')).toContainText('Uploaded and ready');
  await expect(step(page, '4')).toHaveAttribute('data-step-mode', 'next');
  await expect(step(page, '5')).toHaveAttribute('data-step-mode', 'later');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-state-3.png'), fullPage: true });

  await page.getByRole('button', { name: 'Continue to Step 4' }).click();
  await expect(step(page, '4')).toHaveAttribute('data-step-mode', 'current');
  await page.getByRole('button', { name: 'Skip this step' }).click();
  await expect(step(page, '5')).toHaveAttribute('data-step-mode', 'current');
  await expect(step(page, '4')).toContainText('Skipped');

  await page.getByRole('button', { name: 'Change photo' }).click();
  await expect(step(page, '1')).toHaveAttribute('data-step-mode', 'current');
  await assertModes(page, { 1: 'current', 2: 'next', 3: 'later', 4: 'later', 5: 'later' });
  await page.screenshot({ path: path.join(SHOTS, 'desktop-state-5.png'), fullPage: true });
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await expect(step(page, '2')).toHaveAttribute('data-step-mode', 'current');
  await expect(step(page, '3')).toHaveAttribute('data-step-mode', 'next');
  await expect(step(page, '4')).toHaveAttribute('data-step-mode', 'later');
  await expect(step(page, '5')).toHaveAttribute('data-step-mode', 'later');
  await assertHeadingWeights(page);
});

test('mobile wizard keeps the same step states', async ({ browser }) => {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    viewport: { width: 390, height: 844 }
  });
  await context.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, sessionToken());
  const page = await context.newPage();
  await stubApis(page);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(sessionToken())}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Step 1:')).toBeVisible({ timeout: 60000 });
  await expect(step(page, '1')).toHaveAttribute('data-step-mode', 'current');
  await expect(step(page, '2')).toHaveAttribute('data-step-mode', 'next');
  await page.screenshot({ path: path.join(SHOTS, 'mobile-state-1.png'), fullPage: true });
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await expect(step(page, '2')).toHaveAttribute('data-step-mode', 'current');
  await page.getByRole('button', { name: 'Upload photo' }).click();
  await expect(step(page, '3')).toHaveAttribute('data-step-mode', 'current', { timeout: 120000 });
  await page.screenshot({ path: path.join(SHOTS, 'mobile-state-3.png'), fullPage: true });
  await page.getByRole('button', { name: 'Change photo' }).click();
  await expect(step(page, '1')).toHaveAttribute('data-step-mode', 'current');
  await page.screenshot({ path: path.join(SHOTS, 'mobile-state-5.png'), fullPage: true });
  await assertHeadingWeights(page);
  await context.close();
});
