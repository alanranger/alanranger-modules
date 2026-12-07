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
const { outlineTopLeft } = require('../lib/photo-critique/circle-edit.js');

const MEMBER = `pw-q0130-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0130-member-feedback-layout'
);

test.describe.configure({ mode: 'serial' });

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

function withWheres(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 80, y: 40 };
  out.step2.points[3].where = { x: 85, y: 50 };
  out.technique_lines[2].where = { x: 78, y: 55 };
  return out;
}

async function seedAnnual(memberId) {
  await sb().from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
}

async function seedComplete(memberId) {
  const client = sb();
  const patched = withWheres(mockCritique({ intention: 'the quiet of early light', genre: 'Landscape' }));
  const { data: row, error } = await client.from('critiques').insert({
    member_id: memberId,
    source: 'member',
    route: 'A',
    intention: 'the quiet of early light',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    critique: patched
  }).select('id').single();
  expect(error, error?.message || 'insert critique').toBeFalsy();
  await saveDisplayCopy(client, row.id, fs.readFileSync(fixture));
  return { token: sessionFor(memberId), id: row.id };
}

async function wipeMember(memberId) {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', memberId);
  for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
  await client.from('critiques').delete().eq('member_id', memberId);
  const { data: account } = await client
    .from('credit_accounts')
    .select('id')
    .eq('memberstack_id', memberId)
    .maybeSingle();
  if (account?.id) {
    await client.from('credit_ledger').delete().eq('account_id', account.id);
    await client.from('credit_accounts').delete().eq('id', account.id);
  }
  await client.from('ms_members_cache').delete().eq('member_id', memberId);
}

function boxPoint(box, fx, fy) {
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

async function dragMouse(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

async function drawOn(page, testId) {
  const el = page.getByTestId(testId);
  await el.scrollIntoViewIfNeeded();
  await expect(el).toBeVisible();
  const box = await el.boundingBox();
  const from = boxPoint(box, 0.18, 0.18);
  const to = boxPoint(box, 0.34, 0.32);
  await dragMouse(page, from, to);
  return { box, from, to, shape: { x: 0.18, y: 0.18, rx: 0.16, ry: 0.14 } };
}

async function loginPage(page, token, id) {
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, token);
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(token)}`);
  await expect(page.getByTestId('mf-panel')).toBeVisible();
}

async function sampleAround(page, testId, shape) {
  const p = outlineTopLeft(shape);
  return page.evaluate(({ id, fx, fy }) => {
    const c = document.querySelector(`[data-testid="${id}"]`);
    const x = Math.round(fx * c.width);
    const y = Math.round(fy * c.height);
    return [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].map(([dx, dy]) => {
      const px = Math.max(0, Math.min(c.width - 1, x + dx));
      const py = Math.max(0, Math.min(c.height - 1, y + dy));
      const d = c.getContext('2d').getImageData(px, py, 1, 1).data;
      return [d[0], d[1], d[2], d[3]];
    });
  }, { id: testId, fx: p.x, fy: p.y });
}

function hasBlueBadge(samples) {
  return samples.some(([r, , b, a]) => a > 180 && b > 180 && r > 80 && r < 210);
}

function hasOrangeBadge(samples) {
  return samples.some(([r, g, b, a]) => a > 180 && r > 180 && g < 160 && b < 80);
}

async function assertCardUnderPhoto(page, canvasId) {
  const photo = await page.getByTestId(canvasId).boundingBox();
  const card = await page.getByTestId('mf-circ-A').boundingBox();
  const stack = page.getByTestId('mf-circ-stack');
  await expect(stack.getByTestId('mf-circ-A')).toBeVisible();
  expect(card.y).toBeGreaterThan(photo.y + photo.height - 12);
  expect(Math.abs(card.x - photo.x)).toBeLessThan(48);
}

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  await seedAnnual(MEMBER);
});

test.afterAll(async () => {
  await wipeMember(MEMBER);
});

test('circle letter on outline, card under photo, marker tip closes', async ({ page }) => {
  const seeded = await seedComplete(MEMBER);
  const panel = page.getByTestId('mf-panel');
  await loginPage(page, seeded.token, seeded.id);

  await page.getByTestId('mf-circle-mode').click();
  const first = await drawOn(page, 'mf-draw-surface');
  await expect(page.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
  expect(hasBlueBadge(await sampleAround(page, 'mf-draw-surface', first.shape))).toBeTruthy();
  await assertCardUnderPhoto(page, 'mf-draw-surface');
  await page.screenshot({ path: path.join(shots, 'desktop-circle-a.png'), fullPage: true });

  await page.getByTestId('mf-circ-A').click();
  const live = await page.getByTestId('mf-draw-surface').boundingBox();
  const beforeRx = Number(await page.getByTestId('mf-draw-surface').getAttribute('data-rx'));
  await dragMouse(page, boxPoint(live, 0.34, 0.18), boxPoint(live, 0.52, 0.18));
  await expect.poll(async () => Number(await page.getByTestId('mf-draw-surface').getAttribute('data-rx'))).toBeGreaterThan(beforeRx);
  await dragMouse(page, boxPoint(live, 0.18, 0.18), boxPoint(live, 0.28, 0.4));
  await page.screenshot({ path: path.join(shots, 'desktop-circle-moved.png'), fullPage: true });
  await page.getByTestId('mf-circ-remove-A').click();
  await expect(page.getByTestId('mf-circ-A')).toHaveCount(0);

  await page.getByTestId('mf-circle-mode').click();
  await panel.getByTestId('mf-marker-2').click();
  await expect(panel.getByTestId('mf-marker-2')).toHaveClass(/open/);
  await expect(panel.getByTestId('mf-marker-2').getByTestId('mf-marker-tip')).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'desktop-marker-open.png'), fullPage: true });
  const mk = await panel.getByTestId('mf-marker-2').boundingBox();
  await page.mouse.move(mk.x + mk.width / 2, mk.y + mk.height / 2);
  await page.mouse.move(mk.x + mk.width / 2 + 140, mk.y + mk.height / 2);
  await expect(panel.getByTestId('mf-marker-2')).not.toHaveClass(/open/);
  await panel.getByTestId('mf-marker-2').click();
  await expect(panel.getByTestId('mf-marker-2').getByTestId('mf-marker-tip')).toBeVisible();
  await page.getByTestId('mf-useful-quite').click();
  await expect(panel.getByTestId('mf-marker-2')).not.toHaveClass(/open/);
  await panel.getByTestId('mf-marker-2').click();
  await page.getByTestId('mf-circle-mode').click();
  await expect(panel.getByTestId('mf-marker-2')).not.toHaveClass(/open/);
  await expect(panel.locator('.ar-pz-fig.ar-pz-hide-tips')).toHaveCount(1);
  await page.screenshot({ path: path.join(shots, 'desktop-circle-mode-no-tip.png'), fullPage: true });

  const adminTok = sessionFor('pw-q0130-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const adminPage = await page.context().newPage();
  await adminPage.addInitScript((session) => {
    window.localStorage.setItem('ar_admin_session_ls', session);
    window.sessionStorage.setItem('ar_admin_session', session);
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, adminTok);
  await adminPage.goto(`/academy/admin/critiques/${seeded.id}`);
  await expect(adminPage.getByTestId('admin-circle-canvas')).toBeVisible();
  const drawn = await drawOn(adminPage, 'admin-circle-canvas');
  await expect(adminPage.getByPlaceholder("What's here?")).toBeVisible({ timeout: 8000 });
  expect(hasOrangeBadge(await sampleAround(adminPage, 'admin-circle-canvas', drawn.shape))).toBeTruthy();
  const adminBox = await adminPage.getByTestId('admin-circle-canvas').boundingBox();
  const adminBefore = Number(await adminPage.getByTestId('admin-circle-canvas').getAttribute('data-rx'));
  await dragMouse(adminPage, boxPoint(adminBox, 0.34, 0.18), boxPoint(adminBox, 0.52, 0.18));
  await expect.poll(async () => Number(await adminPage.getByTestId('admin-circle-canvas').getAttribute('data-rx'))).toBeGreaterThan(adminBefore);
  await dragMouse(adminPage, boxPoint(adminBox, 0.18, 0.18), boxPoint(adminBox, 0.3, 0.4));
  await adminPage.getByLabel('Remove circle 1').click();
  await expect(adminPage.getByPlaceholder("What's here?")).toHaveCount(0);
  await adminPage.screenshot({ path: path.join(shots, 'admin-circles.png'), fullPage: true });
});

test('phone: card under photo, letter on outline, tip closes', async ({ page }) => {
  const seeded = await seedComplete(MEMBER);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginPage(page, seeded.token, seeded.id);
  const panel = page.getByTestId('mf-panel');
  await page.getByTestId('mf-circle-mode').click();
  const first = await drawOn(page, 'mf-draw-surface');
  await expect(page.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
  await assertCardUnderPhoto(page, 'mf-draw-surface');
  expect(hasBlueBadge(await sampleAround(page, 'mf-draw-surface', first.shape))).toBeTruthy();
  await page.screenshot({ path: path.join(shots, 'phone-circle-a.png'), fullPage: true });
  await page.getByTestId('mf-circ-A').click();
  const live = await page.getByTestId('mf-draw-surface').boundingBox();
  const beforeRx = Number(await page.getByTestId('mf-draw-surface').getAttribute('data-rx'));
  await dragMouse(page, boxPoint(live, 0.34, 0.18), boxPoint(live, 0.52, 0.18));
  await expect.poll(async () => Number(await page.getByTestId('mf-draw-surface').getAttribute('data-rx'))).toBeGreaterThan(beforeRx);
  await page.getByTestId('mf-circ-remove-A').click();
  await expect(page.getByTestId('mf-circ-A')).toHaveCount(0);
  await page.getByTestId('mf-circle-mode').click();
  await panel.getByTestId('mf-marker-2').click();
  await expect(panel.getByTestId('mf-marker-2').getByTestId('mf-marker-tip')).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'phone-marker-open.png'), fullPage: true });
  await page.getByTestId('mf-useful-quite').click();
  await expect(panel.getByTestId('mf-marker-2')).not.toHaveClass(/open/);
  await panel.getByTestId('mf-marker-2').click();
  await page.getByTestId('mf-circle-mode').click();
  await expect(panel.getByTestId('mf-marker-2')).not.toHaveClass(/open/);
  await page.screenshot({ path: path.join(shots, 'phone-circle-mode-no-tip.png'), fullPage: true });
});
