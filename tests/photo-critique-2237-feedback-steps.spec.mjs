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

const MEMBER = `pw-q2237-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2237-feedback-steps'
);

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

async function notOrange(btn) {
  const bg = await btn.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toMatch(/rgb\(\s*229\s*,\s*114\s*,\s*0\s*\)/);
}

async function assertSteps(root) {
  await expect(root.getByTestId('mf-step-1')).toContainText('Step 1 – Check its points');
  await expect(root.getByTestId('mf-step-2')).toContainText('Step 2 – Did it miss anything?');
  await expect(root.getByTestId('mf-step-3')).toContainText('Step 3 – Overall');
  const order = await root.evaluate((el) => (
    [...el.querySelectorAll('[data-testid="mf-step-1"], [data-testid="mf-step-2"], [data-testid="mf-step-3"]')]
      .map((n) => n.getAttribute('data-testid'))
  ));
  expect(order).toEqual(['mf-step-1', 'mf-step-2', 'mf-step-3']);
  const circle = root.getByTestId('mf-step-2').getByTestId('mf-circle-mode');
  const undo = root.getByTestId('mf-step-2').getByTestId('mf-undo');
  await expect(circle).toBeVisible();
  await expect(undo).toBeVisible();
  await notOrange(circle);
  await notOrange(undo);
}

async function drawCircle(page) {
  const surface = page.locator('[data-testid="mf-panel"] [data-testid="mf-draw-surface"]');
  await surface.scrollIntoViewIfNeeded();
  await expect(surface).toBeVisible();
  await expect.poll(async () => {
    const box = await surface.boundingBox();
    return box && box.width > 20 && box.height > 20;
  }).toBeTruthy();
  const box = await surface.boundingBox();
  const x0 = box.x + box.width * 0.18;
  const y0 = box.y + box.height * 0.18;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + box.width * 0.16, y0 + box.height * 0.14, { steps: 10 });
  await page.mouse.up();
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
  await client.from('critiques').delete().eq('member_id', MEMBER);
});

test('three steps in normal view and Zoom; circle under step 2; send saves', async ({ page }) => {
  fs.mkdirSync(shots, { recursive: true });
  const seeded = await seedComplete();
  const client = sb();
  const { data: beforeC } = await client.from('critiques').select('*').eq('id', seeded.id).single();

  await page.setViewportSize({ width: 1707, height: 960 });
  await gotoCritique(page, seeded.token, seeded.id);
  const col = page.getByTestId('mf-feedback-column');
  await assertSteps(col);
  await expect(page.getByTestId('mf-howto')).not.toContainText(/Circle something/i);
  await col.getByTestId('mf-circle-mode').click();
  await expect(col.getByTestId('mf-circle-mode')).toHaveText(/Drawing – drag on the photo/);
  await expect(col.getByTestId('mf-circle-mode')).toHaveClass(/on/);
  await page.screenshot({ path: path.join(shots, 'normal-1707.png') });

  await page.getByRole('button', { name: /Zoom/ }).first().click();
  const aside = page.getByTestId('mf-zoom-aside');
  await expect(page.getByTestId('mf-zoom-howto')).toHaveText('Nothing is lost when you close Zoom.');
  await assertSteps(aside);
  await expect(aside.getByTestId('mf-circle-mode')).toHaveText(/Drawing – drag on the photo/);
  await drawCircle(page);
  await expect(aside.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
  await aside.getByTestId('mf-circ-label-A').fill('q2237 missed tree');
  await page.screenshot({ path: path.join(shots, 'zoom-1707.png') });
  await page.getByTestId('mf-zoom-close').click();
  await expect(col.getByTestId('mf-circ-A')).toBeVisible();

  const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await col.getByTestId('mf-send').click();
  expect((await put).ok()).toBeTruthy();
  await expect(page.getByTestId('mf-confirm')).toHaveAttribute('data-kind', 'ok');
  await page.screenshot({ path: path.join(shots, 'confirm-1707.png') });
  await page.getByTestId('mf-confirm-ok').click();

  const { data: afterFb } = await client.from('critique_member_feedback').select('*').eq('critique_id', seeded.id);
  expect(afterFb.length).toBe(1);
  expect(afterFb[0].circles.length).toBe(1);
  expect(afterFb[0].circles[0].n).toBe('A');
  expect(afterFb[0].circles[0].label).toBe('q2237 missed tree');
  expect(afterFb[0].locked_at).toBeFalsy();
  const { data: afterC } = await client.from('critiques').select('*').eq('id', seeded.id).single();
  expect(afterC.status).toBe(beforeC.status);
  expect(JSON.stringify(afterC.critique)).toBe(JSON.stringify(beforeC.critique));

  await page.setViewportSize({ width: 390, height: 844 });
  await assertSteps(page.getByTestId('mf-feedback-column'));
  await page.screenshot({ path: path.join(shots, 'normal-390.png') });
  await page.getByRole('button', { name: /Zoom/ }).first().click();
  await assertSteps(page.getByTestId('mf-zoom-aside'));
  await page.screenshot({ path: path.join(shots, 'zoom-390.png') });
});
