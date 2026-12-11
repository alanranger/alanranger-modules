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

const MEMBER = `pw-q2105-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2105-critique-zoom-feedback'
);

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function sessionFor(memberId) {
  return mintSession({ memberId, email: `${memberId}@example.test`, isAdmin: true });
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
  const token = sessionFor(MEMBER);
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
  await sb().from('critiques').update({ critique: patched }).eq('id', up.critique_id);
  return { token, id: up.critique_id };
}

async function drawOnCanvas(page, testId = 'mf-draw-surface') {
  const surface = page.getByTestId(testId).first();
  await expect(surface).toBeVisible();
  const box = await surface.boundingBox();
  expect(box).toBeTruthy();
  const x0 = box.x + box.width * 0.35;
  const y0 = box.y + box.height * 0.35;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + box.width * 0.12, y0 + box.height * 0.1, { steps: 10 });
  await page.mouse.up();
}

async function runZoomFeedbackFlow(page, { mobile = false, zoomAlreadyOpen = false } = {}) {
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });

  if (!zoomAlreadyOpen) await page.getByRole('button', { name: /Zoom/i }).first().click();
  await expect(page.getByTestId('mf-zoom-aside')).toBeVisible();
  await expect(page.getByTestId('mf-zoom-howto')).toContainText(/Nothing is lost when you close Zoom/i);

  await page.locator('.ar-pz-lb.open [data-testid="mf-marker-2"]').click();
  const step2Key = await page.locator('[data-testid="mf-zoom-aside"] [data-mf-card].sel-pt').getAttribute('data-testid');
  expect(step2Key).toBeTruthy();
  const agreeId = step2Key.replace('mf-point-', 'mf-agree-');
  await page.getByTestId(agreeId).click();
  await page.locator(`[data-testid="${step2Key}"] textarea`).fill('Looks right in zoom.');

  if (!mobile) {
    await page.getByRole('button', { name: 'Actual size' }).click();
    const view = page.locator('.ar-pz-lbview').first();
    const vb = await view.boundingBox();
    if (vb) {
      await page.mouse.move(vb.x + vb.width * 0.5, vb.y + vb.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(vb.x + vb.width * 0.5 + 80, vb.y + vb.height * 0.5 + 50, { steps: 6 });
      await page.mouse.up();
    }
  }
  await page.getByTestId('mf-circle-mode').click();
  await expect(page.getByTestId('mf-circle-mode')).toHaveClass(/on/);
  await drawOnCanvas(page);
  await expect(page.getByTestId('mf-circ-label-A')).toBeVisible({ timeout: 8000 });

  await page.getByRole('button', { name: /Close ✕/ }).click();
  await expect(page.getByTestId('mf-zoom-aside')).toHaveCount(0);
  await expect(page.getByTestId(agreeId)).toHaveClass(/yes/);
  await expect(page.locator(`[data-testid="${step2Key}"] textarea`)).toHaveValue('Looks right in zoom.');
  await expect(page.getByTestId('mf-photo-circ-A')).toBeVisible();

  await page.getByRole('button', { name: /Zoom/i }).first().click();
  await expect(page.getByTestId(agreeId)).toHaveClass(/yes/);
  await expect(page.getByTestId('mf-circ-label-A')).toBeVisible();

  return { agreeId, step2Key };
}

test.describe.configure({ mode: 'serial' });

let seeded;

test.afterAll(async () => {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) {
    await deleteCritiqueAndStorage(client, r.id);
  }
  await client.from('critiques').delete().eq('member_id', MEMBER);
});

async function gotoCritique(page, token, id) {
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, token);
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(token)}`);
  await expect(page.getByTestId('mf-panel')).toBeVisible();
}

test('desktop zoom keeps feedback state and saves circles', async ({ page, request }) => {
  fs.mkdirSync(shots, { recursive: true });
  seeded = await seedComplete(request);
  const client = sb();
  const { token, id } = seeded;

  const { data: beforeC } = await client.from('critiques').select('*').eq('id', id).single();
  const { data: beforeLed } = await client.from('credit_ledger').select('id').limit(30);

  await gotoCritique(page, token, id);
  await expect(page.getByTestId('mf-zoom-hint')).toContainText(/You can give feedback and circle things there too/i);
  await page.getByRole('button', { name: /Zoom/i }).first().click();
  await page.screenshot({ path: path.join(shots, 'desktop-zoom-open.png') });

  const { agreeId, step2Key } = await runZoomFeedbackFlow(page, { mobile: false, zoomAlreadyOpen: true });

  await page.getByTestId('mf-useful-quite').click();
  const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await page.getByTestId('mf-send').click();
  const putRes = await put;
  expect(putRes.ok()).toBeTruthy();
  await expect(page.getByTestId('mf-thanks')).toBeVisible();

  const { data: fb } = await client.from('critique_member_feedback').select('*').eq('critique_id', id).single();
  const key = step2Key.replace('mf-point-', '');
  expect(fb.point_marks.some((m) => m.key === key && m.mark === 'agree' && m.comment === 'Looks right in zoom.')).toBeTruthy();
  expect(fb.circles.length).toBe(1);
  expect(fb.circles[0].x).toBeGreaterThan(0);
  expect(fb.circles[0].x).toBeLessThanOrEqual(1);
  expect(fb.circles[0].y).toBeGreaterThan(0);
  expect(fb.circles[0].y).toBeLessThanOrEqual(1);
  expect(fb.usefulness).toBe('quite');

  const { data: afterC } = await client.from('critiques').select('*').eq('id', id).single();
  const critiqueKeys = Object.keys(beforeC).sort();
  expect(Object.keys(afterC).sort()).toEqual(critiqueKeys);
  for (const k of critiqueKeys) {
    expect(afterC[k]).toEqual(beforeC[k]);
  }
  const { data: afterLed } = await client.from('credit_ledger').select('id').limit(30);
  expect((afterLed || []).map((r) => r.id).sort().join(',')).toBe((beforeLed || []).map((r) => r.id).sort().join(','));

  await page.screenshot({ path: path.join(shots, 'desktop-after-send.png'), fullPage: true });
});

test('mobile zoom feedback sheet', async ({ page, request }) => {
  const mobile = await seedComplete(request);
  await gotoCritique(page, mobile.token, mobile.id);
  const { step2Key } = await runZoomFeedbackFlow(page, { mobile: true });
  await page.getByTestId('mf-useful-quite').click();
  const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await page.getByTestId('mf-send').click();
  const putRes = await put;
  expect(putRes.ok()).toBeTruthy();
  const { data: fb } = await sb().from('critique_member_feedback').select('*').eq('critique_id', mobile.id).single();
  const key = step2Key.replace('mf-point-', '');
  expect(fb.point_marks.some((m) => m.key === key && m.mark === 'agree')).toBeTruthy();
  expect(fb.circles.length).toBe(1);
  await page.screenshot({ path: path.join(shots, 'mobile-zoom-feedback.png'), fullPage: true });
});