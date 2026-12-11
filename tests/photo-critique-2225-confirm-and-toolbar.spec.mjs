import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q2225-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2225-confirm-and-toolbar'
);
const NOTE = 'q2225 note keep me';

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function sessionFor(memberId) {
  return mintSession({ memberId, email: `${memberId}@example.test` });
}

function withWheres(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 80, y: 40 };
  out.step2.points[3].where = { x: 85, y: 50 };
  out.technique_lines[2].where = { x: 78, y: 55 };
  return out;
}

async function seedComplete() {
  const client = sb();
  const patched = withWheres(mockCritique({ intention: 'the quiet of early light', genre: 'Landscape' }));
  const { data, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'test_batch',
    route: 'A',
    intention: 'the quiet of early light',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    critique: patched
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  await saveDisplayCopy(client, data.id, fs.readFileSync(fixture));
  return { token: sessionFor(MEMBER), id: data.id };
}

async function gotoCritique(page, token, id) {
  await page.addInitScript((a) => {
    window.sessionStorage.setItem('ar_critique_session', a.token);
    window.localStorage.setItem('ar_critique_session_ls', a.token);
    window.sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    window.sessionStorage.setItem('ar_critique_bound', a.memberId);
    window.localStorage.removeItem('ar_admin_session_ls');
    window.sessionStorage.removeItem('ar_admin_session');
  }, { token, memberId: MEMBER });
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(token)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
}

function fullyInView(page, box) {
  const vp = page.viewportSize();
  expect(box, 'bounding box').toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 2);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 2);
}

async function assertToolbar(page) {
  const zoom = page.locator('.ar-pz-lb.open');
  await expect(zoom).toBeVisible();
  const tools = zoom.locator('.ar-pz-lbtools');
  const names = ['−', '+', 'Actual size', 'Fit', /Markers on|Markers off/, /Close/];
  for (const name of names) {
    fullyInView(page, await tools.getByRole('button', { name }).boundingBox());
  }
}

async function fillDraft(page, root) {
  await root.getByTestId('mf-useful-quite').click();
  await root.getByTestId('mf-note').fill(NOTE);
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
  await client.from('critiques').delete().eq('member_id', MEMBER);
});

const VIEWS = [
  { name: '1680', width: 1680, height: 930 },
  { name: '1707', width: 1707, height: 960 },
  { name: '2560', width: 2560, height: 1400 },
  { name: '390', width: 390, height: 844 }
];

test('confirm popup after save, error keeps draft, toolbar fits', async ({ page }) => {
  fs.mkdirSync(shots, { recursive: true });
  const seeded = await seedComplete();
  const client = sb();
  const { data: beforeC } = await client.from('critiques').select('*').eq('id', seeded.id).single();
  const { data: beforeFb } = await client.from('critique_member_feedback').select('*').eq('critique_id', seeded.id);

  await page.setViewportSize({ width: 1707, height: 960 });
  await gotoCritique(page, seeded.token, seeded.id);
  await fillDraft(page, page.getByTestId('mf-feedback-column'));

  await page.getByRole('button', { name: /Zoom/ }).first().click();
  await assertToolbar(page);
  await page.screenshot({ path: path.join(shots, 'zoom-toolbar-1707.png') });

  await page.route('**/member-feedback', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"forced"}' });
      return;
    }
    await route.continue();
  });
  await page.locator('[data-testid="mf-zoom-aside"] [data-testid="mf-send"]').click();
  await expect(page.getByTestId('mf-confirm')).toHaveAttribute('data-kind', 'fail');
  await expect(page.getByTestId('mf-confirm-msg')).toContainText(/didn.t send/i);
  await expect(page.locator('[data-testid="mf-zoom-aside"] [data-testid="mf-useful-quite"]')).toHaveClass(/yes/);
  await expect(page.locator('[data-testid="mf-zoom-aside"] [data-testid="mf-note"]')).toHaveValue(NOTE);
  await expect(page.locator('[data-testid="mf-zoom-aside"] [data-testid="mf-send"]')).toBeEnabled();
  await page.screenshot({ path: path.join(shots, 'confirm-fail.png') });
  await page.getByTestId('mf-confirm-ok').click();
  await expect(page.getByTestId('mf-confirm')).toHaveCount(0);
  await page.unroute('**/member-feedback');

  const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await page.locator('[data-testid="mf-zoom-aside"] [data-testid="mf-send"]').click();
  expect((await put).ok()).toBeTruthy();
  await expect(page.getByTestId('mf-confirm')).toHaveAttribute('data-kind', 'ok');
  await expect(page.getByTestId('mf-confirm-msg')).toContainText(/sent to Alan/i);
  await expect(page.getByTestId('mf-zoom-sent')).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'confirm-ok-zoom.png') });
  await page.getByTestId('mf-confirm-ok').click();
  await page.getByTestId('mf-zoom-close').click();

  const { data: afterFb } = await client.from('critique_member_feedback').select('*').eq('critique_id', seeded.id);
  expect(afterFb.length).toBe(1);
  expect(afterFb[0].usefulness).toBe('quite');
  expect(afterFb[0].note).toBe(NOTE);
  expect(afterFb[0].member_id).toBe(MEMBER);
  expect(afterFb[0].locked_at).toBeFalsy();
  expect(beforeFb || []).toHaveLength(0);
  const { data: afterC } = await client.from('critiques').select('*').eq('id', seeded.id).single();
  expect(afterC.status).toBe(beforeC.status);
  expect(JSON.stringify(afterC.critique)).toBe(JSON.stringify(beforeC.critique));

  await page.getByTestId('mf-useful-very').click();
  const put2 = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await page.getByTestId('mf-feedback-column').getByTestId('mf-send').click();
  expect((await put2).ok()).toBeTruthy();
  await expect(page.getByTestId('mf-confirm')).toHaveAttribute('data-kind', 'ok');
  await page.screenshot({ path: path.join(shots, 'confirm-ok-normal.png') });
  await page.getByTestId('mf-confirm-ok').click();

  for (const v of VIEWS) {
    await page.setViewportSize({ width: v.width, height: v.height });
    await page.getByRole('button', { name: /Zoom/ }).first().click();
    await assertToolbar(page);
    await page.screenshot({ path: path.join(shots, `toolbar-${v.name}.png`) });
    await page.getByTestId('mf-zoom-close').click();
  }
});

test('toolbar fits at 1707 CSS px with 1.5 scale', async ({ browser }) => {
  const seeded = await seedComplete();
  const ctx = await browser.newContext({
    viewport: { width: 1707, height: 960 },
    deviceScaleFactor: 1.5,
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'https://alanranger-modules.vercel.app'
  });
  const page = await ctx.newPage();
  await gotoCritique(page, seeded.token, seeded.id);
  await page.getByRole('button', { name: /Zoom/ }).first().click();
  await assertToolbar(page);
  await page.screenshot({
    path: path.join(shots, 'toolbar-1707-dpr15.png')
  });
  await ctx.close();
});
