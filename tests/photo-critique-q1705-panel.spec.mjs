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
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1705-panel';
fs.mkdirSync(SHOTS, { recursive: true });

function sessionToken() {
  return mintSession({
    memberId: 'pw-q1705-panel',
    email: 'pw-q1705-panel@example.test',
    isAdmin: true
  });
}

async function openUpload(page) {
  await page.route('**/api/photo-critique/list**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        allowance: { unlimited: true, remaining: 99, left: 99, plan: 'admin', can_buy_packs: false },
        critiqued_total: 0,
        items: [],
        page: 1,
        total_pages: 1,
        total_visible: 0
      })
    })
  );
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, sessionToken());
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(sessionToken())}`, { waitUntil: 'domcontentloaded' });
}

test('area cards are equal size with centred icons on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openUpload(page);
  const grid = page.locator('[data-get-areas="1"]');
  await expect(grid).toBeVisible({ timeout: 60000 });
  const cards = grid.locator('> *');
  await expect(cards).toHaveCount(4);
  const boxes = await cards.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    })
  );
  const w0 = boxes[0].w;
  const h0 = boxes[0].h;
  for (const b of boxes) {
    expect(Math.abs(b.w - w0)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.h - h0)).toBeLessThanOrEqual(1);
  }
  const areaIcons = grid.locator('[data-get-ic]');
  const glanceIcon = page.locator('[data-get-glance="1"] [data-get-ic]').first();
  for (let i = 0; i < 4; i++) {
    const ic = areaIcons.nth(i);
    await expect(ic).toHaveCSS('display', 'grid');
    await expect(ic).toHaveCSS('place-items', 'center');
    const size = await ic.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    const glanceSize = await glanceIcon.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    expect(Math.abs(size.w - glanceSize.w)).toBeLessThanOrEqual(1);
    expect(Math.abs(size.h - glanceSize.h)).toBeLessThanOrEqual(1);
    const centre = await ic.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const gEl = el.firstElementChild || el;
      const g = gEl.getBoundingClientRect();
      return {
        dx: Math.abs((g.left + g.width / 2) - (r.left + r.width / 2)),
        dy: Math.abs((g.top + g.height / 2) - (r.top + r.height / 2))
      };
    });
    expect(centre.dx).toBeLessThanOrEqual(1);
    expect(centre.dy).toBeLessThanOrEqual(1);
  }
  const lines = await grid.getByText('Attention').evaluate((el) => el.getClientRects().length);
  expect(lines).toBeLessThanOrEqual(2);
  await page.locator('[data-get-panel="1"]').screenshot({ path: path.join(SHOTS, 'desktop.png') });
});

test('area cards stack on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openUpload(page);
  const grid = page.locator('[data-get-areas="1"]');
  await expect(grid).toBeVisible({ timeout: 60000 });
  await page.locator('[data-get-panel="1"]').screenshot({ path: path.join(SHOTS, 'mobile.png') });
});