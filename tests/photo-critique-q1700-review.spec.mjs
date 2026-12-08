/**
 * Q1700 — Next unreviewed after current, marker cards stay on-screen, admin photo markers.
 * Throwaway pw- rows only. No AI spend. Does not touch Alan's verdicts.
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

const MEMBER = `pw-q1700-${crypto.randomUUID().slice(0, 8)}`;
const BATCH = 'pw-q1700-batch';
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1700-admin-review';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');

test.describe.configure({ mode: 'serial' });
fs.mkdirSync(SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: 'pw-q1700-admin', email: ADMIN_EMAIL, isAdmin: true });
}

function withLeftWhere(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 6, y: 42 };
  out.step2.points[3].where = { x: 18, y: 55 };
  out.technique_lines[2].where = { x: 12, y: 70 };
  return out;
}

async function seedOne(createdAt) {
  const client = sb();
  const patched = withLeftWhere(mockCritique({ intention: 'q1700 quiet light', genre: 'Landscape' }));
  const { data, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'test_batch',
    route: 'A',
    intention: 'q1700 quiet light',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    batch_label: BATCH,
    created_at: createdAt,
    critique: patched
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  await saveDisplayCopy(client, data.id, fs.readFileSync(fixture));
  return data.id;
}

async function wipe() {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) {
    await client.from('critique_reviews').delete().eq('critique_id', r.id);
    await deleteCritiqueAndStorage(client, r.id);
  }
  await client.from('critiques').delete().eq('member_id', MEMBER);
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
}

async function adminPage(page, pathUrl) {
  const token = adminTok();
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  const join = pathUrl.includes('?') ? '&' : '?';
  await page.goto(`${pathUrl}${join}session=${encodeURIComponent(token)}`);
}

function tipInside(box, vp) {
  expect(box.x).toBeGreaterThanOrEqual(-2);
  expect(box.y).toBeGreaterThanOrEqual(-2);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 2);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 2);
}

test.beforeAll(async () => {
  test.skip(!LIVE, 'Run against live after deploy');
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  if (!LIVE) return;
  await wipe();
});

test('Done next walks unreviewed after current inside the batch', async ({ page }) => {
  const ids = [
    await seedOne('2026-12-08T10:00:00.000Z'),
    await seedOne('2026-12-08T10:01:00.000Z'),
    await seedOne('2026-12-08T10:02:00.000Z')
  ];
  const newestFirst = [...ids].reverse();
  await page.setViewportSize({ width: 1440, height: 900 });
  await adminPage(page, `/academy/admin/critiques/${newestFirst[0]}?batch=${encodeURIComponent(BATCH)}`);
  await expect(page.getByRole('heading', { name: /study/i })).toBeVisible({ timeout: 30000 });
  const seen = [];
  for (let i = 0; i < 3; i += 1) {
    await expect(page.getByText(/of \d+ to review/)).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('done-next')).toBeVisible();
    await page.getByTestId('verdict-partial').click();
    await expect(page.getByTestId('done-next')).toBeEnabled();
    const before = page.url();
    await page.getByTestId('done-next').click();
    await page.waitForURL((url) => url.href !== before, { timeout: 30000 });
    seen.push(before);
  }
  expect(page.url()).toMatch(/note=all_reviewed/);
  await expect(page.getByText('All reviewed')).toBeVisible();
  const visited = seen.map((u) => u.match(/critiques\/([0-9a-f-]+)/i)?.[1]);
  expect(visited[0]).toBe(newestFirst[0]);
  expect(visited[1]).toBe(newestFirst[1]);
  expect(visited[2]).toBe(newestFirst[2]);
});

test('left-edge marker card stays inside 1440 and 390', async ({ page }) => {
  const id = await seedOne('2026-12-08T11:00:00.000Z');
  const token = adminTok();
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);

  async function shot(width, height, file) {
    await page.setViewportSize({ width, height });
    await page.goto(`/academy/admin/critiques/${id}?batch=${encodeURIComponent(BATCH)}&session=${encodeURIComponent(token)}`);
    await expect(page.getByRole('heading', { name: /study/i })).toBeVisible({ timeout: 30000 });
    const frame = page.frameLocator('iframe[title="Member critique view"]');
    await expect(frame.getByTestId('mf-marker-1')).toBeVisible({ timeout: 20000 });
    await frame.getByTestId('mf-marker-1').click();
    const tip = frame.getByTestId('mf-marker-tip');
    await expect(tip).toBeVisible();
    const box = await tip.boundingBox();
    const iframe = page.locator('iframe[title="Member critique view"]');
    const vp = await iframe.boundingBox();
    tipInside({ x: box.x - vp.x, y: box.y - vp.y, width: box.width, height: box.height }, { width: vp.width, height: vp.height });
    await page.screenshot({ path: path.join(SHOTS, file), clip: vp });
  }
  await shot(1440, 900, 'marker-card-1440.png');
  await shot(390, 844, 'marker-card-390.png');
});

test('admin photo markers match rows and drawing still works', async ({ page }) => {
  const id = await seedOne('2026-12-08T12:00:00.000Z');
  await page.setViewportSize({ width: 1440, height: 900 });
  await adminPage(page, `/academy/admin/critiques/${id}?batch=${encodeURIComponent(BATCH)}`);
  await expect(page.getByRole('heading', { name: /study/i })).toBeVisible({ timeout: 30000 });
  const adminPhoto = page.locator('[data-testid="admin-circle-canvas"]').locator('xpath=ancestor::div[contains(@class,"ar-pz-fig")]');
  await expect(page.getByTestId('admin-circle-canvas')).toBeVisible();
  await expect(adminPhoto.getByTestId('mf-marker-1')).toBeVisible();
  await page.getByLabel('Marker 1').click();
  await expect(page.locator('[data-finding-key="diagnosis:0"]')).toHaveCSS('outline-color', /229,\s*114,\s*0|rgb\(229,\s*114,\s*0\)/);
  await adminPhoto.getByTestId('mf-marker-1').click();
  const canvas = page.getByTestId('admin-circle-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.82, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByPlaceholder("What's here?")).toBeVisible();
  await page.screenshot({
    path: path.join(SHOTS, 'admin-markers-1440.png'),
    clip: await page.locator('.ar-admin-critique-detail').boundingBox().then((b) => ({
      x: Math.max(0, b.x),
      y: Math.max(0, b.y),
      width: Math.min(900, b.width),
      height: Math.min(700, b.height)
    }))
  });
});
