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
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, sessionToken());
  await page.goto(
    `https://alanranger-modules.vercel.app/tools/photo-critique?session=${encodeURIComponent(sessionToken())}`,
    { waitUntil: 'domcontentloaded', timeout: 90000 }
  );
}

test('area cards are equal size with centred icons on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openUpload(page);
  const grid = page.locator('[data-get-areas="1"]');
  await expect(grid).toBeVisible({ timeout: 60000 });
  const cards = grid.locator('[class*="getArea"]');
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
  const iconOff = await page.locator('[data-get-ic]').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const glyph = el.firstChild;
      const range = document.createRange();
      range.selectNodeContents(el);
      const g = range.getBoundingClientRect();
      return {
        dx: Math.abs((g.left + g.width / 2) - (r.left + r.width / 2)),
        dy: Math.abs((g.top + g.height / 2) - (r.top + r.height / 2))
      };
    })
  );
  for (const d of iconOff) {
    expect(d.dx).toBeLessThanOrEqual(1.5);
    expect(d.dy).toBeLessThanOrEqual(1.5);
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
