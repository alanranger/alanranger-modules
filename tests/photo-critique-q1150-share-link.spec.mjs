/**
 * Q1150 — admin read-only critique share links (throwaway pw- critiques).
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
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q1150-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_ID = 'pw-q1150-admin';
const ADMIN_EMAIL = 'info@alanranger.com';
const MEMBER_B = `pw-q1150b-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1150-share-link';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';

fs.mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: ADMIN_ID, email: ADMIN_EMAIL, isAdmin: true });
}

function memberTok() {
  return mintSession({ memberId: MEMBER_B, email: `${MEMBER_B}@example.com`, isAdmin: false });
}

async function seedComplete() {
  const client = sb();
  const body = mockCritique({ intention: 'Share link test', genre: 'Landscape' });
  const { data: row, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'member',
    route: 'A',
    intention: 'Share link test',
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
  for (const r of rows || []) {
    await client.from('critique_shares').delete().eq('critique_id', r.id);
    await deleteCritiqueAndStorage(client, r.id);
  }
}

let critiqueId;
let shareUrl;

test.beforeAll(async () => {
  await wipe();
  critiqueId = await seedComplete();
});

test.afterAll(async () => {
  await wipe();
});

test('admin creates share link and public API has no PII', async ({ request }) => {
  const res = await request.post(`${base}/api/photo-critique/${critiqueId}/share`, {
    headers: { Authorization: `Bearer ${adminTok()}` }
  });
  expect(res.ok()).toBeTruthy();
  const json = await res.json();
  expect(json.url).toMatch(/\/tools\/photo-critique\/share\//);
  shareUrl = json.url;

  const res2 = await request.post(`${base}/api/photo-critique/${critiqueId}/share`, {
    headers: { Authorization: `Bearer ${adminTok()}` }
  });
  const json2 = await res2.json();
  expect(json2.reused).toBe(true);
  expect(json2.url).toBe(shareUrl);

  const token = shareUrl.split('/').pop();
  const pub = await request.get(`${base}/api/photo-critique/share/${token}`);
  expect(pub.ok()).toBeTruthy();
  const body = await pub.json();
  const raw = JSON.stringify(body);
  expect(raw).not.toMatch(/member_id/);
  expect(raw).not.toMatch(/@/);
  expect(body.critique?.critique?.title).toBeTruthy();
});

test('shared page read-only at 390 and 1440', async ({ browser }) => {
  test.skip(!shareUrl, 'no share url');
  const ctx = await browser.newContext({ storageState: undefined });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(shareUrl, { waitUntil: 'networkidle' });
  await expect(page.locator('img').first()).toBeVisible();
  await expect(page.getByText(/Agree|Not right|Circle something it missed/i)).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'shared-390.png'), fullPage: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(SHOTS, 'shared-1440.png'), fullPage: true });
  await ctx.close();
});

test('revoked link shows unavailable', async ({ request, browser }) => {
  test.skip(!shareUrl, 'no share url');
  const del = await request.delete(`${base}/api/photo-critique/${critiqueId}/share`, {
    headers: { Authorization: `Bearer ${adminTok()}` }
  });
  expect(del.ok()).toBeTruthy();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(shareUrl, { waitUntil: 'networkidle' });
  await expect(page.getByText(/no longer available/i)).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'revoked.png') });
  await ctx.close();
});

test('member session does not see Share button', async ({ page }) => {
  if (LIVE) test.skip(true, 'member token only reliable locally');
  await page.addInitScript((tok) => {
    window.sessionStorage.setItem('ar_critique_session', tok);
  }, memberTok());
  await page.goto(`${base}/tools/photo-critique/${critiqueId}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: 'Share link' })).toHaveCount(0);
});