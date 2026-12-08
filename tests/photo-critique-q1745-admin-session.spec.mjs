/**
 * Q1745 — Admin sessions 30 days sliding; return URL; draft restore; revoked av.
 * Throwaway pw- rows only. Does not bump academy_config (would kick Alan).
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

function decodeExp(token) {
  const raw = String(token).slice('critique_session.'.length).split('.')[0];
  const json = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  return json;
}

const MEMBER = `pw-q1745-${crypto.randomUUID().slice(0, 8)}`;
const BATCH = 'pw-q1745-batch';
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1745-admin-session';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');

test.describe.configure({ mode: 'serial' });
fs.mkdirSync(SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok(extra = {}, ttlSec) {
  return mintSession({
    memberId: 'pw-q1745-admin',
    email: ADMIN_EMAIL,
    isAdmin: true,
    ...extra
  }, ttlSec);
}

async function seedOne() {
  const client = sb();
  const { data, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'test_batch',
    route: 'A',
    intention: 'q1745 session',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    batch_label: BATCH,
    critique: mockCritique({ intention: 'q1745 session', genre: 'Landscape' })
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

test('near-expiry admin token renews without redirect', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const token = adminTok({}, 90);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  const renew = page.waitForResponse((r) => r.url().includes('/api/admin/session-renew') && r.request().method() === 'POST', { timeout: 30000 });
  await page.goto('/academy/admin');
  const res = await renew;
  expect(res.ok()).toBeTruthy();
  await expect(page.getByRole('heading', { name: /admin analytics/i })).toBeVisible({ timeout: 45000 });
  await expect(page.getByTestId('admin-sign-out-everywhere')).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem('ar_admin_session_ls'));
  const exp = decodeExp(stored).exp;
  expect(exp * 1000 - Date.now()).toBeGreaterThan(20 * 24 * 60 * 60 * 1000);
  await page.screenshot({
    path: path.join(SHOTS, 'overview-sign-out.png'),
    clip: { x: 0, y: 0, width: 1440, height: 220 }
  });
});

function nestedReturn(href) {
  try {
    const u = new URL(href);
    const ret = u.searchParams.get('return');
    if (ret) return ret;
    const redir = u.searchParams.get('redirect');
    if (redir) return nestedReturn(redir);
  } catch (_e) { /* ignore */ }
  return '';
}

test('expired admin token hands off with the exact critique return URL', async ({ page }) => {
  const id = await seedOne();
  const token = adminTok({}, -60);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  let seen = '';
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    const got = nestedReturn(frame.url());
    if (got) seen = got;
  });
  await page.goto(`/academy/admin/critiques/${id}?batch=${encodeURIComponent(BATCH)}`, { waitUntil: 'commit' });
  await expect.poll(() => seen, { timeout: 20000 }).toContain(`/academy/admin/critiques/${id}`);
  expect(seen).toContain(`batch=${BATCH}`);
});

test('unsaved draft restores after a fresh session on the same page', async ({ page }) => {
  const id = await seedOne();
  const token = adminTok({}, 3600);
  await page.addInitScript((args) => {
    localStorage.setItem('ar_admin_session_ls', args.token);
    sessionStorage.setItem('ar_admin_session', args.token);
    sessionStorage.setItem(`ar_admin_review_draft:${args.id}`, JSON.stringify({
      verdict: 'partial',
      missed: 'q1745 draft note',
      gaps: [],
      annotations: [],
      findingMarks: [{ kind: 'diagnosis', index: 0, mark: 'agree', text: 'draft' }],
      at: Date.now()
    }));
  }, { token, id });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/academy/admin/critiques/${id}?batch=${encodeURIComponent(BATCH)}`);
  await expect(page.getByRole('heading', { name: /study/i })).toBeVisible({ timeout: 45000 });
  await expect(page.getByTestId('verdict-partial')).toHaveCSS('background-color', /rgb\(58, 47, 5\)/);
  await expect(page.getByTestId('verdict-prompt')).toBeVisible();
  await expect(page.locator('[data-finding-key="diagnosis:0"] button[aria-label="Agree"]')).toHaveCSS('background-color', /rgb\(6, 78, 59\)/);
  await page.screenshot({ path: path.join(SHOTS, 'draft-restored.png'), fullPage: false });
});

test('wrong admin token version is rejected without bumping live ver', async ({ page }) => {
  const good = adminTok({}, 3600);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, good);
  await page.goto('/academy/admin');
  await expect(page.getByRole('heading', { name: /admin analytics/i })).toBeVisible({ timeout: 45000 });
  const bad = adminTok({ av: 99999 }, 3600);
  const status = await page.evaluate(async (tok) => {
    const r = await fetch('/api/admin/overview', { headers: { Authorization: `Bearer ${tok}` } });
    return r.status;
  }, bad);
  expect(status).toBe(401);
});
