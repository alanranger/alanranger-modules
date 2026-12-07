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
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1800-glyph-contrast';
fs.mkdirSync(SHOTS, { recursive: true });

function sessionToken() {
  return mintSession({
    memberId: 'pw-q1800-glyph',
    email: 'pw-q1800-glyph@example.test',
    isAdmin: true
  });
}

test('area-box glyphs match strip glyph colour', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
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
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(sessionToken())}`, {
    waitUntil: 'domcontentloaded'
  });
  const panel = page.locator('[data-get-panel="1"]');
  await expect(panel).toBeVisible({ timeout: 60000 });
  const areaColors = await page.locator('[data-get-areas="1"] [data-get-ic]').evaluateAll((els) =>
    els.map((el) => {
      const g = el.firstElementChild || el;
      return getComputedStyle(g).color;
    })
  );
  const stripColors = await page.locator('[data-get-glance="1"] [data-get-ic]').evaluateAll((els) =>
    els.map((el) => {
      const g = el.firstElementChild || el;
      return getComputedStyle(g).color;
    })
  );
  expect(areaColors.length).toBe(4);
  expect(stripColors.length).toBe(3);
  for (const c of areaColors) expect(c).toBe(stripColors[0]);
  await panel.screenshot({ path: path.join(SHOTS, 'desktop.png') });
});
