/**
 * Q0840 — admin "What the member saw" iframe must keep the admin session.
 * Throwaway mintSession only. No AI spend.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = 'mock';
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q0840-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_ID = 'pw-q0840-admin';
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0840-admin-panel';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: ADMIN_ID, email: ADMIN_EMAIL, isAdmin: true });
}

async function seedComplete(intention) {
  const client = sb();
  const body = mockCritique({ intention, genre: 'Landscape' });
  const { data: row, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'member',
    route: 'A',
    intention,
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    critique: body
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  await saveDisplayCopy(client, row.id, fs.readFileSync(fixture));
  return row.id;
}

async function wipe() {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
}

async function interceptLauncher(page) {
  const urls = [];
  await page.route('https://www.alanranger.com/**', async (route) => {
    urls.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<html><body>launcher</body></html>'
    });
  });
  return urls;
}

test.afterAll(async () => { await wipe(); });

test('?review=1 without session does not hand off or clear admin storage', async ({ page }) => {
  const token = adminTok();
  const id = await seedComplete('q0840 review bind');
  const urls = await interceptLauncher(page);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  await page.goto(`/tools/photo-critique/${id}?review=1`);
  await page.waitForTimeout(1200);
  expect(urls, 'launcher handoff').toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('ar_admin_session_ls'))).toBe(token);
  await page.screenshot({ path: path.join(SHOTS, 'review-no-handoff.png'), fullPage: true });
});

test('admin panel iframe shows critique and keeps admin LS', async ({ page }) => {
  test.skip(!LIVE, 'Admin API is the Vercel /api tree; full panel is live after deploy');
  const token = adminTok();
  const idA = await seedComplete('q0840 first quiet light');
  const idB = await seedComplete('q0840 second still water');
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
    localStorage.setItem('ar_critique_session_ls', tok);
    sessionStorage.setItem('ar_critique_session', tok);
  }, token);
  await page.goto(`/academy/admin/critiques/${idA}?session=${encodeURIComponent(token)}`);
  await expect(page.getByText('WHAT THE MEMBER SAW')).toBeVisible({ timeout: 30000 });
  const panel = page.frameLocator('iframe[title="Member critique view"]');
  await expect(panel.getByText('At a glance')).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => localStorage.getItem('ar_admin_session_ls'))).toBeTruthy();
  const iframeSrc = await page.locator('iframe[title="Member critique view"]').getAttribute('src');
  expect(iframeSrc).toContain('review=1');
  expect(iframeSrc).toContain('session=');
  await page.screenshot({ path: path.join(SHOTS, 'admin-panel.png'), fullPage: true });

  const href = await page.getByRole('link', { name: /Open member view/i }).getAttribute('href');
  expect(href).toContain('session=');
  expect(href).toContain(idA);

  const nextHref = await page.getByRole('link', { name: /Next/ }).getAttribute('href');
  if (nextHref && !nextHref.endsWith('#')) {
    await page.getByRole('link', { name: /Next/ }).click();
    await expect(page.frameLocator('iframe[title="Member critique view"]').getByText('At a glance')).toBeVisible({ timeout: 30000 });
    expect(await page.evaluate(() => localStorage.getItem('ar_admin_session_ls'))).toBeTruthy();
    await page.screenshot({ path: path.join(SHOTS, 'admin-panel-next.png'), fullPage: true });
    const prevHref = await page.getByRole('link', { name: /Previous/ }).getAttribute('href');
    if (prevHref && !prevHref.endsWith('#')) {
      await page.getByRole('link', { name: /Previous/ }).click();
      await expect(page.frameLocator('iframe[title="Member critique view"]').getByText('At a glance')).toBeVisible({ timeout: 30000 });
    }
  } else {
    await page.goto(`/academy/admin/critiques/${idB}?session=${encodeURIComponent(token)}`);
    await expect(page.frameLocator('iframe[title="Member critique view"]').getByText('At a glance')).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: path.join(SHOTS, 'admin-panel-next.png'), fullPage: true });
  }
});
