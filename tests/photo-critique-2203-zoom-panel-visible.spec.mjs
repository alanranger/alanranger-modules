import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = 'mock';
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');

const ALAN = '4c4ab047-35db-476e-bf63-6048f2fd15c2';
const MEMBER = `pw-q2203-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2203-zoom-panel-visible'
);

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function sessionFor(memberId, { isAdmin = false, email = null } = {}) {
  return mintSession({
    memberId,
    email: email || `${memberId}@example.test`,
    isAdmin
  });
}

function authHeaders(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

function withWheres(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 80, y: 40 };
  out.step2.points[3].where = { x: 85, y: 50 };
  out.technique_lines[2].where = { x: 78, y: 55 };
  return out;
}

async function seedComplete(request) {
  const token = sessionFor(MEMBER, { isAdmin: true });
  const headers = authHeaders(token);
  const upRes = await request.post('/api/photo-critique/upload-urls', {
    headers,
    data: { intention: 'the quiet of early light', genre: 'Landscape', edited: false }
  });
  const text = await upRes.text();
  expect(upRes.ok(), text.slice(0, 180)).toBeTruthy();
  const up = JSON.parse(text);
  const bytes = fs.readFileSync(fixture);
  for (const u of up.uploads) {
    const put = await request.put(u.signedUrl, {
      headers: { 'Content-Type': 'image/jpeg' },
      data: bytes
    });
    expect(put.ok(), `upload ${u.kind}`).toBeTruthy();
  }
  const runRes = await request.post('/api/photo-critique/run', {
    headers,
    data: { critique_id: up.critique_id }
  });
  const run = await runRes.json();
  expect(runRes.ok(), JSON.stringify(run)).toBeTruthy();
  const patched = withWheres(mockCritique({ intention: 'the quiet of early light', genre: 'Landscape' }));
  await sb().from('critiques').update({ critique: patched }).eq('id', up.critique_id);
  return { token, id: up.critique_id };
}

async function gotoCritique(page, token, id) {
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
    window.localStorage.setItem('ar_admin_session_ls', session);
    window.sessionStorage.setItem('ar_admin_session', session);
  }, token);
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(token)}`);
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
}

function inViewport(page, box) {
  const vp = page.viewportSize();
  expect(box, 'bounding box').toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 2);
  expect(box.y + Math.min(20, box.height)).toBeLessThanOrEqual(vp.height + 2);
}

async function assertZoomChrome(page, { sent = false } = {}) {
  const zoom = page.locator('.ar-pz-lb.open');
  await expect(zoom).toBeVisible();
  await expect(page.getByTestId('mf-zoom-aside')).toBeVisible();
  await expect(page.getByTestId('mf-zoom-howto')).toBeVisible();
  if (sent) await expect(page.getByTestId('mf-zoom-sent')).toBeVisible();
  await expect(page.getByTestId('mf-circle-mode')).toBeVisible();
  const close = page.getByRole('button', { name: /Close ✕/ });
  const markers = page.getByRole('button', { name: /Markers on|Markers off/ }).last();
  inViewport(page, await close.boundingBox());
  inViewport(page, await markers.boundingBox());
  inViewport(page, await page.getByTestId('mf-zoom-aside').boundingBox());
  const marker = zoom.locator('[data-testid="mf-marker-2"]');
  if (await marker.count()) {
    await marker.click();
    await expect(page.locator('[data-testid="mf-zoom-aside"] [data-mf-card].sel-pt')).toBeVisible();
  }
}

async function openEachZoom(page, shotPrefix) {
  const buttons = page.getByRole('button', { name: /Zoom/ });
  const n = await buttons.count();
  expect(n).toBeGreaterThan(0);
  fs.mkdirSync(shots, { recursive: true });
  for (let i = 0; i < n; i += 1) {
    await buttons.nth(i).click();
    await assertZoomChrome(page);
    await page.screenshot({ path: path.join(shots, `${shotPrefix}-zoom-${i}.png`) });
    await page.getByRole('button', { name: /Close ✕/ }).click();
    await expect(page.getByTestId('mf-zoom-aside')).toHaveCount(0);
  }
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) {
    await deleteCritiqueAndStorage(client, r.id);
  }
  await client.from('critiques').delete().eq('member_id', MEMBER);
});

const VIEWS = [
  { name: '1680', width: 1680, height: 930 },
  { name: '2560', width: 2560, height: 1400 },
  { name: '390', width: 390, height: 844 }
];

test('admin Alan critique shows zoom panel in viewport', async ({ page }) => {
  const tok = sessionFor('pw-q2203-admin', { isAdmin: true, email: ADMIN_EMAIL });
  for (const v of VIEWS) {
    await page.setViewportSize({ width: v.width, height: v.height });
    await gotoCritique(page, tok, ALAN);
    await openEachZoom(page, `admin-${v.name}`);
  }
});

test('member throwaway zoom panel before and after send', async ({ page, request }) => {
  const seeded = await seedComplete(request);
  for (const v of VIEWS) {
    await page.setViewportSize({ width: v.width, height: v.height });
    await gotoCritique(page, seeded.token, seeded.id);
    await openEachZoom(page, `member-${v.name}`);
  }
  await page.setViewportSize({ width: 1680, height: 930 });
  await page.getByRole('button', { name: /Zoom/ }).first().click();
  await page.getByTestId('mf-useful-quite').click();
  const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await page.getByTestId('mf-send').click();
  expect((await put).ok()).toBeTruthy();
  await expect(page.getByTestId('mf-thanks')).toBeVisible();
  await page.getByRole('button', { name: /Zoom/ }).first().click();
  await assertZoomChrome(page, { sent: true });
  await page.screenshot({ path: path.join(shots, 'member-after-send.png') });
});
