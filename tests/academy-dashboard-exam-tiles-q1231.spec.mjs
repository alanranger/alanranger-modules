/**
 * Q1231 — v2.6.7 exam titled tiles stay stable (live API labels are "01" not "#01 Exposure").
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DASH_FILE = 'Squarespace Snippets/academy-dashboard-snippet-v2-sends-bearer-token.html';
const STRIP_FILE = 'Squarespace Snippets/academy-do-next-strip-snippet-v2-sends-bearer-token.html';
const DASH_URL = 'https://www.alanranger.com/academy/dashboard';
const API_HOST = 'alanranger-modules.vercel.app';
const SHOTS = process.env.AR_SCREENSHOT_DIR
  || 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-exam-tiles';

const dashSnippet = fs.readFileSync(path.join(root, DASH_FILE), 'utf8');
const stripSnippet = fs.readFileSync(path.join(root, STRIP_FILE), 'utf8');

const EXAM_PROGRESS = {
  trackOrder: ['foundation', 'composition_creative'],
  tracks: {
    foundation: {
      label: 'Foundation',
      modules: [
        { moduleId: 'module-01-exposure', name: 'Exposure', label: '01', order: 1, status: 'not_taken', attempts: 0 },
        { moduleId: 'module-03-shutter', name: 'Shutter', label: '03', order: 3, status: 'not_taken', attempts: 0 },
        { moduleId: 'module-06-metering', name: 'Metering', label: '06', order: 6, status: 'passed', bestScore: 88, attempts: 1 }
      ]
    },
    composition_creative: {
      label: 'Composition & Creative',
      modules: [
        { moduleId: 'c2-03-leading-lines', name: 'Leading Lines', label: '03', order: 3, status: 'failed', bestScore: 62, attempts: 2 },
        { moduleId: 'c2-11-still-life', name: 'Still Life', label: '11', order: 11, status: 'not_taken', attempts: 0 }
      ]
    }
  },
  summary: { passedCount: 1, failedCount: 1, remainingCount: 3, total: 5 }
};

const member = {
  id: 'mem_paid_exam',
  createdAt: '2026-06-01T10:00:00.000Z',
  auth: { email: 'algenon@hotmail.com' },
  planConnections: [{
    status: 'ACTIVE',
    active: true,
    planId: 'pln_academy-annual-membership-h57x0h8g',
    payment: { priceId: 'prc_annual-membership-jj7y0h89' }
  }]
};

async function installMocks(page) {
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard</title>'
    + '<style>body{margin:0;font-family:Arial,sans-serif}</style></head><body><div id="siteWrapper"><main id="page">'
    + stripSnippet + dashSnippet + '</main></div></body></html>';

  await page.addInitScript(({ m }) => {
    window.$memberstackDom = {
      getCurrentMember: async () => ({ data: m }),
      getMemberCookie: () => 'test-bearer-token',
      onAuthChange: () => {},
      openPlanBillingPortal: async () => {},
      logout: async () => {}
    };
  }, { m: member });

  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'www.alanranger.com' && url.pathname === '/academy/dashboard') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    }
    if (url.hostname === API_HOST && url.pathname.startsWith('/api/')) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      let body = {};
      if (url.pathname === '/api/exams/progress') body = EXAM_PROGRESS;
      if (url.pathname === '/api/academy/member-data') body = { member_id: member.id, last_logins: [], last_login: null };
      if (url.pathname === '/api/academy/trial-status') body = { isExpiredTrial: false, hasConverted: true };
      if (url.pathname === '/api/academy/pricing') {
        body = { monthly_offer_enabled: true, annual: { gbp: 79 }, monthly: { gbp: 8.99 } };
      }
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    }
    return route.fulfill({ status: 200, body: '' });
  });

  fs.mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(DASH_URL + '#exams');
}

function tileSnapshot() {
  return [...document.querySelectorAll('#ar-exams-titled-grid .ar-fp-mod-btn')].map((el) => ({
    name: el.getAttribute('data-module-name') || '',
    cnt: (el.querySelector('.ar-fp-mod-btn__cnt') || {}).textContent || '',
    ttl: (el.querySelector('.ar-fp-mod-btn__ttl') || {}).textContent || '',
    tile: (el.querySelector('.ar-fp-mod-btn__tile') || {}).textContent || '',
    text: el.textContent || '',
    overflow: el.scrollWidth > el.clientWidth + 1
  }));
}

function expectCleanTiles(rows) {
  expect(rows.length).toBeGreaterThan(0);
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  expect(byName.Exposure.cnt).toBe('1');
  expect(byName.Exposure.ttl).toBe('Exposure');
  expect(byName.Exposure.tile).toBe('#01');
  expect(byName.Shutter.cnt).toBe('3');
  expect(byName.Shutter.ttl).toBe('Shutter');
  expect(byName.Shutter.tile).toBe('#03');
  expect(byName['Leading Lines'].cnt).toBe('3');
  expect(byName['Leading Lines'].ttl).toBe('Leading Lines');
  expect(byName['Leading Lines'].tile).toBe('#03');
  expect(byName['Still Life'].cnt).toBe('11');
  expect(byName['Still Life'].ttl).toBe('Still Life');
  expect(byName['Still Life'].tile).toBe('#11');
  for (const row of rows) {
    expect(row.text).not.toMatch(/#\d{2}[A-Za-z]/);
    expect(row.ttl).not.toMatch(/#\d/);
    expect(row.tile).toMatch(/^#\d{2}$/);
    expect(row.overflow).toBe(false);
  }
}

test.describe('q1231 exam titled tile stability', () => {
  test('live 01 labels paint number + name + #nn once', async ({ page }) => {
    await installMocks(page);
    await page.waitForSelector('#ar-exams-titled-grid .ar-fp-mod-btn', { timeout: 20000 });
    const initial = await page.evaluate(tileSnapshot);
    expectCleanTiles(initial);
    await page.screenshot({ path: path.join(SHOTS, 'exams-titles-t0.png'), fullPage: true });
  });

  test('text unchanged after repeated exam mini-grid refresh', async ({ page }) => {
    await installMocks(page);
    await page.waitForSelector('#ar-exams-titled-grid .ar-fp-mod-btn', { timeout: 20000 });

    const initial = await page.evaluate(tileSnapshot);
    expectCleanTiles(initial);

    for (let i = 0; i < 12; i++) {
      await page.evaluate(() => {
        window.examProgressData = window.examProgressData || { tracks: {} };
        if (typeof window.refreshExamMiniGridFromCache === 'function') window.refreshExamMiniGridFromCache();
        if (typeof window.__arDashNavShow === 'function') window.__arDashNavShow('exams', '', { skipHistory: true });
      });
      await page.waitForTimeout(250);
    }

    const after = await page.evaluate(tileSnapshot);
    expect(after.length).toBe(initial.length);
    for (let j = 0; j < initial.length; j++) {
      expect(after[j].text).toBe(initial[j].text);
      expect(after[j].ttl).toBe(initial[j].ttl);
      expect(after[j].tile).toBe(initial[j].tile);
    }
    expectCleanTiles(after);

    await page.screenshot({ path: path.join(SHOTS, 'exams-titles-after-refresh-loop.png'), fullPage: true });
  });

  test('repairs already-mashed 1Exposure#01 text on restyle', async ({ page }) => {
    await installMocks(page);
    await page.waitForSelector('#ar-exams-titled-grid .ar-fp-mod-btn', { timeout: 20000 });

    await page.evaluate(() => {
      document.querySelectorAll('#ar-exams-titled-grid .ar-exam-module-pill').forEach((el) => {
        const name = el.getAttribute('data-module-name') || 'X';
        const n = el.getAttribute('data-exam-label') || '01';
        el.removeAttribute('data-ar-fp');
        el.textContent = n.replace(/^0/, '') + name + '#' + n + name.slice(1);
      });
    });

    await page.evaluate(() => {
      if (typeof window.__arDashNavShow === 'function') window.__arDashNavShow('exams', '', { skipHistory: true });
    });
    await page.waitForTimeout(400);

    const repaired = await page.evaluate(tileSnapshot);
    expectCleanTiles(repaired);
    await page.screenshot({ path: path.join(SHOTS, 'exams-titles-repaired-mash.png'), fullPage: true });
  });
});
