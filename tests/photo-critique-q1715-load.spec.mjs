/**
 * Q1715 — Critiques list loading placeholders, no fake zeros. No AI spend.
 */
import path from 'node:path';
import fs from 'node:fs';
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

const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1715-list-load';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

function isListGet(r) {
  if (r.request().method() !== 'GET') return false;
  const u = r.url();
  return u.includes('/api/admin/critiques') && !u.includes('view=');
}

async function asAdmin(page) {
  const token = mintSession({
    memberId: 'pw-q1715-admin',
    email: 'info@alanranger.com',
    isAdmin: true
  });
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  return token;
}

async function shotRegion(page, file, topEl, bottomEl) {
  const title = await topEl.boundingBox();
  const bottom = await bottomEl.boundingBox();
  const vp = page.viewportSize();
  const y = Math.max(0, title.y - 8);
  const height = Math.min(vp.height - y, (bottom.y + bottom.height) - y + 12);
  await page.screenshot({
    path: path.join(SHOTS, file),
    clip: { x: 0, y, width: vp.width, height: Math.max(80, height) }
  });
}

test.describe.serial('Q1715 list load', () => {
  test.skip(!LIVE, 'Run against live after deploy');

  test('loading placeholders then tiles, timings', async ({ page }) => {
    const token = await asAdmin(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/api/admin/critiques', async (route) => {
      const u = route.request().url();
      if (route.request().method() === 'GET' && !u.includes('view=')) {
        await new Promise((r) => setTimeout(r, 2500));
      }
      await route.continue();
    });
    const t0 = Date.now();
    const listWait = page.waitForResponse(isListGet, { timeout: 60000 });
    await page.goto(`/academy/admin/critiques?session=${encodeURIComponent(token)}`);
    await expect(page.getByTestId('critiques-load-status')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Loading critiques/i)).toBeVisible();
    const toReview = page.locator('.ar-admin-kpi-tile', { has: page.getByText(/^To review$/i) });
    await expect(toReview.getByText('…')).toBeVisible();
    await expect(page.getByText(/0 match \/ 0 partly/i)).toHaveCount(0);
    await shotRegion(
      page,
      'loading-1440.png',
      page.getByRole('heading', { name: 'Critique review' }),
      page.getByTestId('critiques-load-status')
    );
    const resp = await listWait;
    const apiMs = Date.now() - t0;
    expect(resp.ok()).toBeTruthy();
    await page.unroute('**/api/admin/critiques');
    await expect.poll(async () => {
      const t = await page.locator('.ar-admin-kpi-tile', { has: page.getByText(/Tests\s*\/\s*Admin/i) }).innerText();
      return Number((t.match(/REVIEWS\s+(\d+)/i) || [])[1] || 0);
    }, { timeout: 30000 }).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('critiques-load-status')).toHaveCount(0);
    await shotRegion(
      page,
      'loaded-tiles-1440.png',
      page.getByRole('heading', { name: 'Critique review' }),
      page.getByText(/App-tracked spend this month/)
    );
    fs.writeFileSync(path.join(SHOTS, 'timings.json'), JSON.stringify({
      at: new Date().toISOString(),
      list_get_ms_with_2s_delay: apiMs,
      note: 'includes 2500ms route delay; subtract 2500 for network+server'
    }, null, 2));
  });

  test('Retry after API error', async ({ page }) => {
    const token = await asAdmin(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    let failOnce = true;
    await page.route('**/api/admin/critiques', async (route) => {
      const u = route.request().url();
      if (route.request().method() === 'GET' && !u.includes('view=') && failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'forced' })
        });
        return;
      }
      await route.continue();
    });
    await page.goto(`/academy/admin/critiques?session=${encodeURIComponent(token)}`);
    await expect(page.getByTestId('critiques-load-error')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Couldn't load critiques/i)).toBeVisible();
    await shotRegion(
      page,
      'error-retry-1440.png',
      page.getByRole('heading', { name: 'Critique review' }),
      page.getByTestId('critiques-retry')
    );
    await page.getByTestId('critiques-retry').click();
    await expect.poll(async () => {
      const t = await page.locator('.ar-admin-kpi-tile', { has: page.getByText(/Tests\s*\/\s*Admin/i) }).innerText();
      return Number((t.match(/REVIEWS\s+(\d+)/i) || [])[1] || 0);
    }, { timeout: 30000 }).toBeGreaterThanOrEqual(1);
  });
});
