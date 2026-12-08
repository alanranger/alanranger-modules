/**
 * Q1625 — Critiques tiles: Tests/Admin, Clients, Total. No AI spend.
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

const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1625-critique-tiles';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

function money(text) {
  const m = String(text || '').replace(/,/g, '').match(/£\s*([0-9]+(?:\.[0-9]+)?)/);
  return m ? Number(m[1]) : null;
}

test('Tests/Admin, Clients, Total tiles at 1440 and 390', async ({ page }) => {
  test.skip(!LIVE, 'Run against live after deploy');
  const token = mintSession({
    memberId: 'pw-q1625-admin',
    email: 'info@alanranger.com',
    isAdmin: true
  });
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  const listWait = page.waitForResponse((r) => r.url().includes('/api/admin/critiques') && r.request().method() === 'GET', { timeout: 30000 });
  await page.goto(`/academy/admin/critiques?session=${encodeURIComponent(token)}`);
  await listWait;
  await expect(page.getByRole('heading', { name: 'Critique review' })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('App-tracked spend (excludes testing outside the app)')).toHaveCount(0);
  await expect(page.getByText('Test vs real')).toHaveCount(0);
  await expect(page.getByText(/Tests\s*\/\s*Admin/i)).toBeVisible();
  await expect(page.getByText(/^Clients$/i)).toBeVisible();
  await expect(page.getByText(/^Total$/i)).toBeVisible();
  await expect(page.getByText(/App-tracked spend this month, £ incl 20% VAT/)).toBeVisible();

  const testsTile = page.locator('.ar-admin-kpi-tile', { has: page.getByText(/Tests\s*\/\s*Admin/i) });
  const clientsTile = page.locator('.ar-admin-kpi-tile', { has: page.getByText(/^Clients$/i) });
  const totalTile = page.locator('.ar-admin-kpi-tile', { has: page.getByText(/^Total$/i) });
  await expect.poll(async () => {
    const t = await testsTile.innerText();
    return Number((t.match(/REVIEWS\s+(\d+)/i) || [])[1] || 0);
  }, { timeout: 30000 }).toBeGreaterThanOrEqual(50);
  const testsText = await testsTile.innerText();
  const clientsText = await clientsTile.innerText();
  const totalText = await totalTile.innerText();
  const testsReviews = Number((testsText.match(/REVIEWS\s+(\d+)/i) || [])[1]);
  const clientsReviews = Number((clientsText.match(/REVIEWS\s+(\d+)/i) || [])[1]);
  const totalReviews = Number((totalText.match(/REVIEWS\s+(\d+)/i) || [])[1]);
  expect(totalReviews).toBe(testsReviews + clientsReviews);
  expect(clientsReviews).toBe(0);
  expect(testsReviews).toBeGreaterThanOrEqual(50);
  const testsCost = money(testsText);
  const clientsCost = money(clientsText);
  const totalCost = money(totalText);
  expect(Math.round((testsCost + clientsCost) * 100) / 100).toBe(totalCost);
  async function shotTiles(file) {
    const title = await page.getByRole('heading', { name: 'Critique review' }).boundingBox();
    const note = await page.getByText(/App-tracked spend this month/).boundingBox();
    const vp = page.viewportSize();
    await page.screenshot({
      path: path.join(SHOTS, file),
      clip: {
        x: 0,
        y: Math.max(0, title.y - 8),
        width: vp.width,
        height: (note.y + note.height) - title.y + 16
      }
    });
  }
  await shotTiles('tiles-1440.png');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText(/Tests\s*\/\s*Admin/i)).toBeVisible();
  await shotTiles('tiles-390.png');
});
