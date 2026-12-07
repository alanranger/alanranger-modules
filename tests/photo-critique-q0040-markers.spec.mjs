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

const MEMBER = `pw-q0040-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0040-member-feedback-markers'
);
const FB_COLS = [
  'id', 'critique_id', 'member_id', 'point_marks', 'circles', 'usefulness',
  'note', 'submitted_at', 'updated_at', 'locked_at'
];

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

async function seedAnnual(memberId) {
  await sb().from('ms_members_cache').upsert({
    member_id: memberId,
    email: `${memberId}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
}

async function seedComplete(request, memberId) {
  const token = sessionFor(memberId, { isAdmin: true });
  const headers = authHeaders(token);
  const upRes = await request.post('/api/photo-critique/upload-urls', {
    headers,
    data: { intention: 'the quiet of early light', genre: 'Landscape', edited: false }
  });
  const up = await upRes.json();
  expect(upRes.ok(), JSON.stringify(up)).toBeTruthy();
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
  await sb().from('critiques').update({ critique: patched, member_id: memberId }).eq('id', up.critique_id);
  return { token: sessionFor(memberId), id: up.critique_id };
}

async function wipeMember(memberId) {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', memberId);
  for (const r of rows || []) {
    await deleteCritiqueAndStorage(client, r.id);
  }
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

async function dragTouch(page, testId, from, to) {
  const loc = page.getByTestId(testId);
  const ev = (type, p, buttons) => loc.dispatchEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: p.x,
    clientY: p.y,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    buttons
  });
  await ev('pointerdown', from, 1);
  await ev('pointermove', to, 1);
  await ev('pointerup', to, 0);
}

async function drawOn(page, testId, useTouch) {
  const el = page.getByTestId(testId);
  await el.scrollIntoViewIfNeeded();
  await expect(el).toBeVisible();
  const box = await el.boundingBox();
  expect(box).toBeTruthy();
  const from = boxPoint(box, 0.18, 0.18);
  const to = boxPoint(box, 0.34, 0.32);
  if (useTouch) await dragTouch(page, testId, from, to);
  else await dragMouse(page, from, to);
  return { box, from, to };
}

async function loginPage(page, token, id) {
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, token);
  await page.goto(`/tools/photo-critique/${id}`);
  await expect(page.getByTestId('mf-panel')).toBeVisible();
}

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  await seedAnnual(MEMBER);
});

test.afterAll(async () => {
  await wipeMember(MEMBER);
});

test('markers open cards; member circles move resize delete; DB keeps B', async ({ page, request }) => {
  const seeded = await seedComplete(request, MEMBER);
  const { token, id } = seeded;
  const client = sb();
  const { data: beforeFb } = await client.from('critique_member_feedback').select('*');
  const beforeIds = new Set((beforeFb || []).map((r) => r.id));

  await loginPage(page, token, id);
  await page.getByTestId('mf-marker-2').click();
  const card2 = page.locator('[data-mf-card="2"]');
  await expect(card2).toHaveClass(/sel-pt/);
  await expect(card2.locator('textarea')).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'desktop-marker-2.png'), fullPage: true });

  await page.locator('[data-mf-card="3"]').click();
  await expect(page.getByTestId('mf-marker-3')).toHaveClass(/sel/);
  await page.screenshot({ path: path.join(shots, 'desktop-card-3.png'), fullPage: true });

  await page.getByTestId('mf-circle-mode').click();
  const first = await drawOn(page, 'mf-draw-surface', false);
  await expect(page.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
  await dragMouse(page, first.from, boxPoint(first.box, 0.28, 0.4));
  await dragMouse(page, boxPoint(first.box, 0.34, 0.18), boxPoint(first.box, 0.42, 0.18));
  await page.screenshot({ path: path.join(shots, 'desktop-circle-a.png'), fullPage: true });
  await page.getByTestId('mf-circ-remove-A').click();
  await expect(page.getByTestId('mf-circ-A')).toHaveCount(0);

  const second = await drawOn(page, 'mf-draw-surface', false);
  await expect(page.getByTestId('mf-circ-B')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('mf-circ-label-B').fill('Bright sky corner pulls my eye out');
  await page.getByTestId('mf-useful-quite').click();
  await page.screenshot({ path: path.join(shots, 'desktop-circle-b.png'), fullPage: true });
  await page.getByTestId('mf-send').click();
  await expect(page.getByTestId('mf-thanks')).toBeVisible();

  const { data: allFb } = await client.from('critique_member_feedback').select('*');
  const newRows = (allFb || []).filter((r) => !beforeIds.has(r.id));
  const mine = (allFb || []).filter((r) => r.critique_id === id);
  expect(mine.length).toBe(1);
  expect(newRows.length).toBe(1);
  expect(mine[0].member_id).toBe(MEMBER);
  expect(mine[0].usefulness).toBe('quite');
  expect(mine[0].circles.length).toBe(1);
  expect(mine[0].circles[0].n).toBe('B');
  expect(mine[0].circles[0].label).toMatch(/Bright sky/);
  expect(mine[0].circles[0].x).toBeGreaterThan(0);
  expect(mine[0].circles[0].x).toBeLessThanOrEqual(1);
  expect(Object.keys(mine[0]).sort().join(',')).toBe([...FB_COLS].sort().join(','));
  expect(second.from.x).toBeGreaterThan(0);

  const adminTok = sessionFor('pw-q0040-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const adminPage = await page.context().newPage();
  await adminPage.addInitScript((session) => {
    window.localStorage.setItem('ar_admin_session_ls', session);
    window.sessionStorage.setItem('ar_admin_session', session);
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, adminTok);
  await adminPage.goto(`/academy/admin/critiques/${id}`);
  await expect(adminPage.getByTestId('admin-circle-canvas')).toBeVisible();
  const drawn = await drawOn(adminPage, 'admin-circle-canvas', false);
  await expect(adminPage.getByPlaceholder("What's here?")).toBeVisible({ timeout: 8000 });
  await dragMouse(adminPage, drawn.from, boxPoint(drawn.box, 0.3, 0.4));
  await dragMouse(adminPage, boxPoint(drawn.box, 0.34, 0.18), boxPoint(drawn.box, 0.44, 0.18));
  await adminPage.getByLabel('Remove circle 1').click();
  await expect(adminPage.getByPlaceholder("What's here?")).toHaveCount(0);
  await drawOn(adminPage, 'admin-circle-canvas', false);
  await adminPage.getByPlaceholder("What's here?").fill('Admin circle after extract');
  await adminPage.getByTestId('verdict-partial').click();
  await expect(adminPage.getByTestId('review-save-status')).toContainText(/Saved/i, { timeout: 15000 });
  await adminPage.screenshot({ path: path.join(shots, 'admin-circles.png'), fullPage: true });

  const { data: review } = await client.from('critique_reviews').select('annotations').eq('critique_id', id).single();
  expect((review.annotations || []).length).toBe(1);
  expect(review.annotations[0].label).toMatch(/Admin circle/);

  await page.reload();
  await expect(page.getByTestId('mf-locked')).toBeVisible();
  await expect(page.getByTestId('mf-circ-remove-B')).toBeDisabled();
  await expect(page.getByTestId('mf-circle-mode')).toBeDisabled();
  await expect(page.getByTestId('mf-send')).toBeDisabled();
  await page.screenshot({ path: path.join(shots, 'desktop-locked.png'), fullPage: true });
});

test('phone touch can draw move resize delete and send B', async ({ page, request }) => {
  const seeded = await seedComplete(request, MEMBER);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginPage(page, seeded.token, seeded.id);
  await page.getByTestId('mf-circle-mode').click();
  const first = await drawOn(page, 'mf-draw-surface', true);
  await expect(page.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
  await dragTouch(page, 'mf-draw-surface', first.from, boxPoint(first.box, 0.28, 0.4));
  await dragTouch(page, 'mf-draw-surface', boxPoint(first.box, 0.34, 0.18), boxPoint(first.box, 0.42, 0.18));
  await page.getByTestId('mf-circ-remove-A').click();
  await expect(page.getByTestId('mf-circ-A')).toHaveCount(0);
  await drawOn(page, 'mf-draw-surface', true);
  await expect(page.getByTestId('mf-circ-B')).toBeVisible();
  await page.getByTestId('mf-circ-label-B').fill('Phone circle on the sky');
  await page.getByTestId('mf-useful-quite').click();
  await page.screenshot({ path: path.join(shots, 'phone-circle-b.png'), fullPage: true });
  await page.getByTestId('mf-send').click();
  await expect(page.getByTestId('mf-thanks')).toBeVisible();
  const { data: fb } = await sb().from('critique_member_feedback').select('circles, usefulness').eq('critique_id', seeded.id).single();
  expect(fb.usefulness).toBe('quite');
  expect(fb.circles.length).toBe(1);
  expect(fb.circles[0].n).toBe('B');
});
