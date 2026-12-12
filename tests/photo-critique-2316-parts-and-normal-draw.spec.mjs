import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { cleanupPwMember } from './pw-test-cleanup.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q2316-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2316-parts-and-normal-draw'
);
const idsFile = path.join(shots, 'critique-ids.txt');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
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
  const token = mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` });
  return { token, id: data.id };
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

async function assertParts(root) {
  await expect(root.getByTestId('mf-step-1')).toContainText('Part 1 – Check its points');
  await expect(root.getByTestId('mf-step-2')).toContainText('Part 2 – Did it miss anything?');
  await expect(root.getByTestId('mf-step-3')).toContainText('Part 3 – Overall');
  await expect(root.getByTestId('mf-step-1')).not.toContainText('Step 1 –');
  await expect(root.getByTestId('mf-point-step4:0')).toContainText('Step 4 ·');
  await expect(root.getByTestId('mf-point-step2:3')).toContainText('Step 2 ·');
}

function photoFrame(page) {
  return page.locator('.ar-mf-wrap > .ar-mf-frame').first();
}

async function drawFromMarker(page) {
  const marker = photoFrame(page).locator('.ar-pz-mk').first();
  await marker.scrollIntoViewIfNeeded();
  await expect(marker).toBeVisible();
  const box = await marker.boundingBox();
  expect(box).toBeTruthy();
  const x0 = box.x + box.width / 2;
  const y0 = box.y + box.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 90, y0 + 70, { steps: 12 });
  await page.mouse.up();
}

async function runViewport(page, { width, height, tag }) {
  const client = sb();
  const seeded = await seedComplete();
  const { data: beforeC } = await client.from('critiques').select('*').eq('id', seeded.id).single();
  fs.appendFileSync(idsFile, `${seeded.id}\t${tag}\t${MEMBER}\n`);

  await page.setViewportSize({ width, height });
  await gotoCritique(page, seeded.token, seeded.id);
  const col = page.getByTestId('mf-feedback-column');
  await assertParts(col);
  await page.screenshot({ path: path.join(shots, `parts-${tag}.png`) });

  await col.getByTestId('mf-circle-mode').scrollIntoViewIfNeeded();
  await col.getByTestId('mf-circle-mode').click();
  await expect(col.getByTestId('mf-circle-mode')).toHaveText(/Drawing – drag on the photo/);
  await drawFromMarker(page);
  await expect(col.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
  await col.getByTestId('mf-circ-label-A').fill(`q2316 ${tag} tree`);
  await page.screenshot({ path: path.join(shots, `draw-normal-${tag}.png`) });

  await col.getByTestId('mf-circle-mode').click();
  await expect(col.getByTestId('mf-circle-mode')).not.toHaveClass(/on/);
  const marker = photoFrame(page).locator('.ar-pz-mk').first();
  const markKind = await marker.getAttribute('data-mark-kind');
  const markIndex = await marker.getAttribute('data-mark-index');
  const pointKey = markKind === 'diagnosis' ? 'step4:0' : `${markKind}:${markIndex}`;
  await marker.click();
  await expect(col.getByTestId(`mf-point-${pointKey}`)).toHaveClass(/sel-pt/);
  await expect(marker).toHaveClass(/sel/);

  const pageCirc = await photoFrame(page).getByTestId('mf-photo-circ-A').evaluate((el) => ({
    left: el.style.left,
    top: el.style.top
  }));
  await page.getByRole('button', { name: /Zoom/ }).first().click();
  const aside = page.getByTestId('mf-zoom-aside');
  await assertParts(aside);
  await expect(aside.getByTestId('mf-circ-A')).toBeVisible();
  const zoomCirc = page.locator('.ar-pz-lb.open [data-testid="mf-photo-circ-A"]');
  await expect(zoomCirc).toBeVisible();
  const zoomPos = await zoomCirc.evaluate((el) => ({ left: el.style.left, top: el.style.top }));
  expect(zoomPos).toEqual(pageCirc);
  await page.screenshot({ path: path.join(shots, `zoom-circle-${tag}.png`) });
  await page.getByTestId('mf-zoom-close').click();

  const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
  await col.getByTestId('mf-send').click();
  expect((await put).ok()).toBeTruthy();
  await expect(page.getByTestId('mf-confirm')).toHaveAttribute('data-kind', 'ok');
  await page.screenshot({ path: path.join(shots, `confirm-${tag}.png`) });
  await page.getByTestId('mf-confirm-ok').click();

  const { data: afterFb } = await client.from('critique_member_feedback').select('*').eq('critique_id', seeded.id);
  expect(afterFb.length).toBe(1);
  expect(afterFb[0].circles.length).toBe(1);
  expect(afterFb[0].circles[0].n).toBe('A');
  expect(afterFb[0].circles[0].label).toBe(`q2316 ${tag} tree`);
  expect(afterFb[0].locked_at).toBeFalsy();
  const { data: afterC } = await client.from('critiques').select('*').eq('id', seeded.id).single();
  expect(afterC.status).toBe(beforeC.status);
  expect(JSON.stringify(afterC.critique)).toBe(JSON.stringify(beforeC.critique));
  return seeded.id;
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  await cleanupPwMember(sb(), MEMBER);
});

test('Part labels + normal-view circle draw at 1707 and 390', async ({ page }) => {
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(idsFile, '');
  const id1707 = await runViewport(page, { width: 1707, height: 960, tag: '1707' });
  const id390 = await runViewport(page, { width: 390, height: 844, tag: '390' });
  expect(id1707).toBeTruthy();
  expect(id390).toBeTruthy();
});
