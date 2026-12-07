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
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1630-panel';
fs.mkdirSync(SHOTS, { recursive: true });

function sessionToken() {
  return mintSession({
    memberId: 'pw-q1630-panel',
    email: 'pw-q1630-panel@example.test',
    isAdmin: true
  });
}

async function stubApis(page) {
  if (LIVE) return;
  const list = {
    allowance: { unlimited: true, remaining: 99, left: 99, plan: 'admin', can_buy_packs: false },
    critiqued_total: 0,
    items: [],
    page: 1,
    total_pages: 1,
    total_visible: 0
  };
  await page.route('**/api/photo-critique/list**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) })
  );
}

async function openUpload(page) {
  await stubApis(page);
  await page.addInitScript((a) => {
    sessionStorage.setItem('ar_critique_session', a);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    localStorage.setItem('ar_critique_session_ls', a);
  }, sessionToken());
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(sessionToken())}`, { waitUntil: 'domcontentloaded' });
}

function panel(page) {
  return page.locator('[data-get-panel="1"]');
}

async function assertPanel(page) {
  const box = panel(page);
  await expect(box).toBeVisible({ timeout: 60000 });
  await expect(box.getByRole('heading', { level: 2, name: /What you.ll get/ })).toBeVisible();
  await expect(box.getByText('Judged against what you intended, the way Alan judges.')).toBeVisible();
  await expect(box.getByText(/Your photo in Alan.s four judgement areas/)).toBeVisible();
  await expect(box.getByText('Purpose & feeling')).toBeVisible();
  await expect(box.getByText('See · Feel · Technique at a glance')).toBeVisible();
  await expect(box.getByText('Focus, tones, colour and edges are checked at full size.')).toBeVisible();
  await expect(box.getByText('One main diagnosis')).toBeVisible();
  await expect(box.getByText('Up to four ranked edits')).toBeVisible();
  await expect(box.getByText(/No scores out of ten\. A mentor.s critique, not a competition mark\./)).toBeVisible();
  await expect(box.getByText('100%')).toHaveCount(0);
  const weights = await box.evaluate((el) => {
    const out = [];
    el.querySelectorAll('*').forEach((n) => {
      const w = Number(getComputedStyle(n).fontWeight) || 0;
      if (w) out.push(w);
    });
    return out;
  });
  for (const w of weights) expect(w).toBeLessThanOrEqual(700);
  const reds = await box.evaluate((el) => {
    const hits = [];
    el.querySelectorAll('*').forEach((n) => {
      for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
        const c = getComputedStyle(n)[prop];
        const m = String(c).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!m) continue;
        const r = Number(m[1]);
        const g = Number(m[2]);
        const b = Number(m[3]);
        if (r > 180 && g < 130 && b < 130) hits.push(`${prop}:${c}`);
      }
    });
    return hits;
  });
  expect(reds).toEqual([]);
}

test('what you will get panel leads with the framework on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openUpload(page);
  await assertPanel(page);
  await page.screenshot({ path: path.join(SHOTS, 'desktop.png'), fullPage: true });
});

test('what you will get panel stacks area cards on mobile', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await openUpload(page);
  await assertPanel(page);
  const cards = panel(page).locator('[data-get-areas="1"] > *');
  const a = await cards.nth(0).boundingBox();
  const b = await cards.nth(1).boundingBox();
  expect(a && b).toBeTruthy();
  expect(b.y).toBeGreaterThan(a.y + a.height - 4);
  await page.screenshot({ path: path.join(SHOTS, 'mobile.png'), fullPage: true });
  await context.close();
});
