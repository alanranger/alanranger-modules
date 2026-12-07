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

const MEMBER = `pw-q2305-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2305-critique-member-feedback'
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

async function drawCircle(page) {
  const fig = page.getByTestId('mf-draw-surface');
  await fig.scrollIntoViewIfNeeded();
  await expect(fig).toBeVisible();
  const box = await fig.boundingBox();
  expect(box).toBeTruthy();
  const x0 = box.x + Math.min(48, box.width * 0.2);
  const y0 = box.y + Math.min(48, box.height * 0.2);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + Math.min(80, box.width * 0.18), y0 + Math.min(60, box.height * 0.16), { steps: 8 });
  await page.mouse.up();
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

test('member can mark points, draw a circle, send, edit; admin lock stops edits', async ({ page, request }) => {
  fs.mkdirSync(shots, { recursive: true });
  seeded = await seedComplete(request);
  const { token, id } = seeded;
  const client = sb();

  const { data: beforeC } = await client.from('critiques').select('*').eq('id', id).single();
  const { data: beforeLed } = await client.from('credit_ledger').select('id').limit(20);

  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, token);
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(token)}`);
  await expect(page.getByTestId('mf-panel')).toBeVisible();
  await page.getByTestId('mf-agree-step4:0').click();
  await page.getByTestId('mf-not-right-step2:3').click();
  await page.locator('[data-testid="mf-point-step2:3"] textarea').fill('The gull is meant to be part of the pattern.');
  await page.getByTestId('mf-circle-mode').click();
  await expect(page.getByTestId('mf-draw-surface')).toBeVisible();
  await drawCircle(page);
  await expect(page.getByTestId('mf-circ-label-A')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('mf-circ-label-A').fill('Bright sky corner pulls my eye out');
  await page.getByTestId('mf-useful-quite').click();
  await page.getByTestId('mf-note').fill('Edits were clear.');
  await page.screenshot({ path: path.join(shots, 'member-desktop.png'), fullPage: true });
  await page.getByTestId('mf-send').click();
  await expect(page.getByTestId('mf-thanks')).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'member-sent.png'), fullPage: true });

  const { data: fb } = await client.from('critique_member_feedback').select('*').eq('critique_id', id);
  expect(fb.length).toBe(1);
  expect(fb[0].member_id).toBe(MEMBER);
  expect(fb[0].usefulness).toBe('quite');
  expect(fb[0].point_marks.some((m) => m.key === 'step4:0' && m.mark === 'agree')).toBeTruthy();
  expect(fb[0].point_marks.some((m) => m.key === 'step2:3' && m.mark === 'not_right')).toBeTruthy();
  expect(fb[0].circles.length).toBe(1);
  expect(fb[0].circles[0].n).toBe('A');
  expect(fb[0].circles[0].x).toBeGreaterThan(0);
  expect(fb[0].circles[0].x).toBeLessThanOrEqual(1);

  const { data: afterC } = await client.from('critiques').select('*').eq('id', id).single();
  expect(afterC.member_feedback).toBe(beforeC.member_feedback);
  expect(afterC.status).toBe(beforeC.status);
  expect(JSON.stringify(afterC.critique)).toBe(JSON.stringify(beforeC.critique));
  const { data: afterLed } = await client.from('credit_ledger').select('id').limit(20);
  expect((afterLed || []).map((r) => r.id).sort().join(',')).toBe((beforeLed || []).map((r) => r.id).sort().join(','));

  await page.getByTestId('mf-useful-very').click();
  await expect(page.getByTestId('mf-send')).toHaveAttribute('data-useful', 'very');
  const put2 = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await page.getByTestId('mf-send').click();
  const putRes = await put2;
  const putJson = await putRes.json();
  expect(putRes.ok(), JSON.stringify(putJson)).toBeTruthy();
  expect(putJson.feedback.usefulness).toBe('very');
  const { data: edited } = await client.from('critique_member_feedback').select('usefulness').eq('critique_id', id).single();
  expect(edited.usefulness).toBe('very');

  const adminTok = sessionFor('pw-q2305-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const adminPage = await page.context().newPage();
  await adminPage.addInitScript((session) => {
    window.localStorage.setItem('ar_admin_session_ls', session);
    window.sessionStorage.setItem('ar_admin_session', session);
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, adminTok);
  await adminPage.goto(`/academy/admin/critiques/${id}`);
  await expect(adminPage.getByTestId('mf-admin-box')).toBeVisible();
  await expect(adminPage.getByText(/Member circle/)).toBeVisible();
  await adminPage.screenshot({ path: path.join(shots, 'admin-panel.png'), fullPage: true });
  await adminPage.getByTestId('verdict-partial').click();
  await expect(adminPage.getByTestId('review-save-status')).toContainText(/Saved/i, { timeout: 15000 });

  await page.reload();
  await expect(page.getByTestId('mf-locked')).toBeVisible();
  await expect(page.getByTestId('mf-send')).toBeDisabled();

  const other = sessionFor(`pw-q2305-other-${crypto.randomUUID().slice(0, 6)}`);
  const forbidden = await request.put(`/api/photo-critique/${id}/member-feedback`, {
    headers: authHeaders(other),
    data: { usefulness: 'quite' }
  });
  expect(forbidden.status()).toBe(403);
});

test('circle drawing works on a mobile viewport', async ({ page, request }) => {
  const mobile = await seedComplete(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
    window.localStorage.setItem('ar_critique_session_ls', session);
  }, mobile.token);
  await page.goto(`/tools/photo-critique/${mobile.id}?session=${encodeURIComponent(mobile.token)}`);
  await expect(page.getByTestId('mf-panel')).toBeVisible();
  await page.getByTestId('mf-circle-mode').click();
  await drawCircle(page);
  await expect(page.getByTestId('mf-circ-A')).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'member-mobile.png'), fullPage: true });
});
