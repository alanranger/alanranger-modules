/**
 * Q1932 — leftover critique/admin HMAC must not survive an Academy member switch.
 * Throwaway mintSession only. No live Memberstack login, no AI spend.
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

const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1932-session-switch';
fs.mkdirSync(SHOTS, { recursive: true });

const ADMIN = 'pw-q1932-admin';
const MEMBER_A = 'pw-q1932-a';
const MEMBER_B = 'pw-q1932-b';

function tokenFor(memberId, isAdmin = false) {
  return mintSession({
    memberId,
    email: isAdmin ? 'info@alanranger.com' : `${memberId}@example.test`,
    isAdmin
  });
}

async function interceptHandoff(page) {
  const urls = [];
  await page.route('https://www.alanranger.com/**', async (route) => {
    urls.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<html><body>handoff</body></html>'
    });
  });
  return urls;
}

test.describe.configure({ mode: 'serial' });

test('Academy referrer + leftover admin HMAC starts handoff', async ({ page }) => {
  const adminTok = tokenFor(ADMIN, true);
  const urls = await interceptHandoff(page);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_critique_session_ls', tok);
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_critique_session', tok);
  }, adminTok);
  await page.goto('/tools/photo-critique', {
    referer: 'https://www.alanranger.com/academy/dashboard'
  });
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  expect(urls[0]).toMatch(/\/academy\/photo-critique-review/);
  await page.screenshot({ path: path.join(SHOTS, 'academy-referrer-handoff.png') });
});

test('leftover admin HMAC + member ?session= adopts the member', async ({ page }) => {
  const adminTok = tokenFor(ADMIN, true);
  const memberTok = tokenFor(MEMBER_A);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_critique_session_ls', tok);
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_critique_session', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, adminTok);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(memberTok)}`);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ar_critique_bound')))
    .toBe(MEMBER_A);
  const storage = await page.evaluate(() => ({
    critiqueLs: localStorage.getItem('ar_critique_session_ls'),
    adminLs: localStorage.getItem('ar_admin_session_ls'),
    bound: sessionStorage.getItem('ar_critique_bound')
  }));
  expect(storage.critiqueLs).toBe(memberTok);
  expect(storage.adminLs).toBeNull();
  expect(storage.bound).toBe(MEMBER_A);
  await expect(page.getByText(/unlimited — admin/i)).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'member-adopts-over-admin.png') });
});

test('member A then member B ?session= binds B', async ({ page }) => {
  const tokA = tokenFor(MEMBER_A);
  const tokB = tokenFor(MEMBER_B);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(tokA)}`);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ar_critique_bound')))
    .toBe(MEMBER_A);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(tokB)}`);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ar_critique_bound')))
    .toBe(MEMBER_B);
  const storage = await page.evaluate(() => ({
    critiqueLs: localStorage.getItem('ar_critique_session_ls'),
    bound: sessionStorage.getItem('ar_critique_bound')
  }));
  expect(storage.critiqueLs).toBe(tokB);
  expect(storage.bound).toBe(MEMBER_B);
  await page.screenshot({ path: path.join(SHOTS, 'member-a-then-b.png') });
});

test('leftover storage without ?session= hands off', async ({ page }) => {
  const adminTok = tokenFor(ADMIN, true);
  const urls = await interceptHandoff(page);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_critique_session_ls', tok);
    localStorage.setItem('ar_admin_session_ls', tok);
  }, adminTok);
  await page.goto('/tools/photo-critique');
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  await page.screenshot({ path: path.join(SHOTS, 'leftover-no-session-handoff.png') });
});
