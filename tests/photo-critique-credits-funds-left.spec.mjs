/**
 * Credits tab: Funds left includes 2 Jan auto-reload; Accounts load quickly.
 * Read-only. Does not run critiques.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}
const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');

const ADMIN_EMAIL = 'info@alanranger.com';
const CONSOLE_USD = 99.37;
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';

test.use({
  extraHTTPHeaders: bypass
    ? { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'true' }
    : {}
});

function adminTok() {
  return mintSession({
    memberId: 'pw-credits-admin',
    email: ADMIN_EMAIL,
    isAdmin: true
  });
}

test('Credits tab funds left includes auto-reload and loads under 5s', async ({ page }) => {
  test.skip(!LIVE, 'Credits API is Vercel /api; set PLAYWRIGHT_BASE_URL to alanranger-modules');
  const tok = adminTok();
  await page.addInitScript((session) => {
    sessionStorage.setItem('ar_admin_session', session);
    localStorage.setItem('ar_admin_session_ls', session);
  }, tok);
  page.on('response', async (res) => {
    if (!res.url().includes('/api/photo-critique/admin-credits')) return;
    const body = await res.text().catch(() => '');
    console.log('admin-credits', res.status(), res.url(), body.slice(0, 400));
  });
  const started = Date.now();
  await page.goto(`/academy/admin/credits?session=${encodeURIComponent(tok)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });
  await expect(page.getByRole('heading', { name: /^Credits$/ })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('9BF0758D-28322921')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('2241-5515-8791')).toHaveCount(0);
  await expect(page.getByText('2412-3673-6839')).toBeVisible();
  await expect(page.getByText('2563-7810-0615')).toBeVisible();
  await expect(page.getByText('2162-5127-6751')).toBeVisible();
  const usdText = await page.getByTestId('funds-left-usd').innerText();
  const usd = Number(String(usdText).replace(/[^0-9.-]/g, ''));
  expect(usd, usdText).toBeGreaterThan(CONSOLE_USD - 1);
  expect(usd, usdText).toBeLessThan(CONSOLE_USD + 2);
  await expect(page.getByRole('heading', { name: /^Accounts$/ })).toBeVisible();
  const accountsStarted = Date.now();
  await expect(page.getByText(/Still loading — slower than usual/i)).toHaveCount(0);
  await expect(page.locator('.ar-admin-table')).toBeVisible({ timeout: 5000 });
  expect(Date.now() - accountsStarted, 'Accounts table under 5s').toBeLessThan(5000);
  expect(Date.now() - started, 'full page').toBeLessThan(25000);
});
