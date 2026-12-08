/**
 * Q1740 — Admin photo markers open member-style feedback card; two-way sync with findings rows.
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

const MEMBER = `pw-q1740-${crypto.randomUUID().slice(0, 8)}`;
const BATCH = 'pw-q1740-batch';
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1740-admin-marker-cards';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');

test.describe.configure({ mode: 'serial' });
fs.mkdirSync(SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: 'pw-q1740-admin', email: ADMIN_EMAIL, isAdmin: true });
}

function withWhere(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 6, y: 42 };
  out.step2.points[3].where = { x: 18, y: 55 };
  return out;
}

async function seedOne() {
  const client = sb();
  const patched = withWhere(mockCritique({ intention: 'q1740 marker card', genre: 'Landscape' }));
  const { data, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'test_batch',
    route: 'A',
    intention: 'q1740 marker card',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    batch_label: BATCH,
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

async function openAdmin(page, id) {
  const token = adminTok();
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
    sessionStorage.setItem('ar_critique_session', tok);
    localStorage.setItem('ar_critique_session_ls', tok);
  }, token);
  await page.goto(`/academy/admin/critiques/${id}?batch=${encodeURIComponent(BATCH)}&session=${encodeURIComponent(token)}`);
  await expect(page.getByTestId('admin-photo-markers')).toBeVisible({ timeout: 45000 });
  return page.locator('[data-testid="admin-photo-markers"]');
}

async function shotPhoto(page, file) {
  const box = await page.getByTestId('admin-photo-markers').boundingBox();
  const vp = page.viewportSize();
  const clip = {
    x: Math.max(0, box.x),
    y: Math.max(0, box.y),
    width: Math.min(vp.width, box.width),
    height: Math.min(vp.height - Math.max(0, box.y), box.height)
  };
  await page.screenshot({ path: path.join(SHOTS, file), clip });
}

test.beforeAll(async () => {
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  await wipe();
});

test('marker card agree / not right / comment syncs with rows', async ({ page }) => {
  const id = await seedOne();
  await page.setViewportSize({ width: 1440, height: 900 });
  const photo = await openAdmin(page, id);
  const m1 = photo.getByTestId('mf-marker-1');
  await expect(m1).toBeVisible();
  await m1.click();
  const tip1 = m1.getByTestId('mf-marker-tip');
  await expect(tip1).toBeVisible();
  await expect(tip1.getByTestId('admin-card-agree-1')).toBeVisible();
  await expect(tip1.getByTestId('admin-card-close-1')).toBeVisible();
  await expect(tip1.getByText(/STEP 4/i)).toBeVisible();
  const tipBox = await tip1.boundingBox();
  expect(tipBox.x).toBeGreaterThanOrEqual(-2);
  expect(tipBox.y).toBeGreaterThanOrEqual(-2);
  expect(tipBox.x + tipBox.width).toBeLessThanOrEqual(1442);
  expect(tipBox.y + tipBox.height).toBeLessThanOrEqual(902);
  await tip1.getByTestId('admin-card-agree-1').click();
  await expect(tip1).toBeHidden();
  await expect(page.locator('[data-finding-key="diagnosis:0"] button[aria-label="Agree"]')).toHaveCSS('background-color', /rgb\(6, 78, 59\)/);
  await shotPhoto(page, 'desktop-marker-1-agree.png');

  const m2 = photo.getByTestId('mf-marker-2');
  await m2.click();
  const tip2 = m2.getByTestId('mf-marker-tip');
  await expect(tip2).toBeVisible();
  await tip2.getByTestId('admin-card-not-right-2').click();
  await tip2.locator('textarea').fill('test comment');
  await tip2.locator('textarea').blur();
  await expect(page.locator('[data-finding-key="step2:3"] button[aria-label="Wrong"]')).toHaveCSS('background-color', /rgb\(69, 10, 10\)/);
  await expect(page.locator('[data-finding-key="step2:3"] [aria-label="Has comment"]')).toBeVisible();
  await expect(page.getByTestId('review-save-status')).toContainText(/Saved/i, { timeout: 15000 });

  await page.reload();
  await expect(page.getByTestId('admin-photo-markers')).toBeVisible({ timeout: 45000 });
  await expect(page.getByTestId('mf-marker-1')).toBeVisible();
  await page.getByTestId('mf-marker-1').click();
  await expect(page.getByTestId('admin-card-agree-1')).toHaveClass(/yes/);
  await page.getByTestId('mf-marker-2').click();
  await expect(page.getByTestId('admin-card-not-right-2')).toHaveClass(/no/);
  await expect(page.getByTestId('mf-marker-2').locator('textarea')).toHaveValue('test comment');
  await expect(page.locator('[data-finding-key="diagnosis:0"] button[aria-label="Agree"]')).toHaveCSS('background-color', /rgb\(6, 78, 59\)/);
  await expect(page.locator('[data-finding-key="step2:3"] button[aria-label="Wrong"]')).toHaveCSS('background-color', /rgb\(69, 10, 10\)/);

  await page.locator('[data-finding-key="diagnosis:0"] button[aria-label="Wrong"]').click();
  await page.getByTestId('mf-marker-1').click();
  await expect(page.getByTestId('admin-card-not-right-1')).toHaveClass(/no/);

  const canvas = page.getByTestId('admin-circle-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width * 0.72, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.32, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByPlaceholder("What's here?")).toBeVisible();

  await expect(page.locator('[data-finding-key="diagnosis:0"] button[aria-label="Marker 1"]')).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('mf-marker-2').click();
  const phoneTip = page.getByTestId('mf-marker-2').getByTestId('mf-marker-tip');
  await expect(phoneTip).toBeVisible();
  const pBox = await phoneTip.boundingBox();
  expect(pBox.x).toBeGreaterThanOrEqual(-2);
  expect(pBox.y).toBeGreaterThanOrEqual(-2);
  expect(pBox.x + pBox.width).toBeLessThanOrEqual(392);
  expect(pBox.y + pBox.height).toBeLessThanOrEqual(846);
  await page.screenshot({ path: path.join(SHOTS, 'phone-marker-card.png') });
});
