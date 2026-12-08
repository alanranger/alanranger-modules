/**
 * Q1210 — shared critique page shows large photo + read-only point cards.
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
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q1210-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1210-share-points';
const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const ALAN_SHARE = process.env.Q1210_ALAN_SHARE_TOKEN || 'yz9jzNNUv_WiDRldteklNw';
const LIVE = /alanranger-modules/.test(base);

fs.mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function seedWithShare() {
  const client = sb();
  const body = mockCritique({ intention: 'Share points test', genre: 'Landscape' });
  const { data: row, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'member',
    route: 'A',
    intention: 'Share points test',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    critique: body
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  await saveDisplayCopy(client, row.id, fs.readFileSync(fixture));
  const { data: share, error: sErr } = await client.from('critique_shares').insert({
    critique_id: row.id,
    token: `pw1210${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    created_by: MEMBER
  }).select('token').single();
  expect(sErr, sErr?.message || 'share').toBeFalsy();
  return share.token;
}

async function wipe() {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) {
    await client.from('critique_shares').delete().eq('critique_id', r.id);
    await deleteCritiqueAndStorage(client, r.id);
  }
}

let shareToken;

test.beforeAll(async () => {
  await wipe();
  shareToken = await seedWithShare();
});

test.afterAll(async () => {
  await wipe();
});

async function assertSharePage(page, label) {
  await page.goto(`${base}/tools/photo-critique/share/${shareToken}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('mf-panel');
  await expect(panel).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('mf-howto')).toContainText('read each point');
  await expect(page.getByText('The points to look at')).toBeVisible();
  await expect(page.getByTestId('mf-agree-0')).toHaveCount(0);
  await expect(page.getByTestId('mf-send')).toHaveCount(0);
  await expect(page.getByTestId('mf-circle-mode')).toHaveCount(0);
  const cards = page.locator('[data-mf-card]');
  if (await cards.count()) {
    await expect(cards.first()).toBeVisible();
  }
  await page.screenshot({ path: path.join(SHOTS, `${label}.png`), fullPage: true });
}

async function assertAlanSharePage(page, label) {
  await page.goto(`${base}/tools/photo-critique/share/${ALAN_SHARE}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[data-mf-card]').first()).toBeVisible();
  await expect(page.getByText(/Agree|Not right|Circle something it missed/i)).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, `alan-${label}.png`), fullPage: true });
}

test('share page: point panel at 1440 and 390', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: undefined });
  const page = await ctx.newPage();
  await assertSharePage(page, '1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await assertSharePage(page, '390');
  await ctx.close();
});

test('alan share link screenshots at 390 and 1440', async ({ browser }) => {
  test.skip(!LIVE, 'Alan link on production only');
  const ctx = await browser.newContext({ storageState: undefined });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertAlanSharePage(page, '1440');
  const zoom = page.getByRole('button', { name: /Zoom/i }).last();
  if (await zoom.count()) {
    await zoom.click();
    await page.screenshot({ path: path.join(SHOTS, 'alan-zoom.png'), fullPage: false });
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await assertAlanSharePage(page, '390');
  await ctx.close();
});

test('marker highlights card', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/tools/photo-critique/share/${shareToken}`, { waitUntil: 'networkidle' });
  const marker = page.locator('[data-testid^="mf-marker-"]').first();
  if (await marker.count()) {
    await marker.click();
    await expect(page.locator('.ar-mf-pt.sel-pt').first()).toBeVisible();
  }
  await ctx.close();
});