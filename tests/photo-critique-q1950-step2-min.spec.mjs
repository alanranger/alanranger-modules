/**
 * Q1950 — Step 2 min 2 points. Throwaway pw- rows for render; live v3.6 retest of 8e179725.
 * Does not make a draft live. Does not change Alan's original.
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
const { createOrReuseShare } = require('../lib/photo-critique/critique-share.js');

const MEMBER = `pw-q1950-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_EMAIL = 'info@alanranger.com';
const ORIG = '8e179725-9d89-43c3-bed4-5c01032b5c9a';
const DRAFT = '488c2caa-0ebb-4d74-8a67-56e544c85509';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1950-step2-min';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
fs.mkdirSync(SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: 'pw-q1950-admin', email: ADMIN_EMAIL, isAdmin: true });
}

function memberTok() {
  return mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test`, isAdmin: false });
}

async function apiCall(page, { method = 'GET', url, token, body }) {
  return page.evaluate(async ({ method, url, token, body }) => {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 240) }; }
    return { ok: res.ok, status: res.status, json };
  }, { method, url, token, body });
}

async function seedTwoPoint(client) {
  const body = mockCritique({ intention: 'pw-q1950 two points', genre: 'Landscape' });
  body.step2.points = [
    { label: 'Route', text: 'The eye finds the jar first.', status: 'ok' },
    { label: 'Right edge', text: 'A bright strip on the right pulls away.', status: 'warn' }
  ];
  const { data, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'test_batch',
    route: 'A',
    intention: 'pw-q1950 two points',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    batch_label: 'pw-q1950-render',
    critique: body
  }).select('id').single();
  expect(error, error?.message || 'insert two-point').toBeFalsy();
  await saveDisplayCopy(client, data.id, fs.readFileSync(fixture));
  return data.id;
}

async function wipeRender() {
  const client = sb();
  const { data: origs } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of origs || []) {
    await client.from('critique_shares').delete().eq('critique_id', r.id);
    await deleteCritiqueAndStorage(client, r.id);
  }
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
}

test.beforeAll(async () => {
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  await wipeRender();
});

test('2 Step 2 points render on member, share, admin and print', async ({ page, browser }) => {
  const client = sb();
  const id = await seedTwoPoint(client);
  const share = await createOrReuseShare(client, id, 'pw-q1950-admin');
  const token = adminTok();
  const mTok = memberTok();

  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
    sessionStorage.setItem('ar_critique_session', tok);
    localStorage.setItem('ar_critique_session_ls', tok);
  }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/academy/admin/critiques/${id}`);
  await expect(page.getByText(/Where the eye goes \(2\)/i)).toBeVisible({ timeout: 45000 });
  await expect(page.getByText('The eye finds the jar first.')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'admin-review-2pts.png'), fullPage: true });

  const memCtx = await browser.newContext();
  const memPage = await memCtx.newPage();
  await memPage.addInitScript((a) => {
    localStorage.setItem('ar_critique_session_ls', a.tok);
    sessionStorage.setItem('ar_critique_session', a.tok);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    sessionStorage.setItem('ar_critique_bound', a.memberId);
    localStorage.removeItem('ar_admin_session_ls');
    sessionStorage.removeItem('ar_admin_session');
  }, { tok: mTok, memberId: MEMBER });
  await memPage.setViewportSize({ width: 1440, height: 900 });
  await memPage.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(mTok)}`);
  await expect(memPage.getByText('Where the eye goes')).toBeVisible({ timeout: 45000 });
  await expect(memPage.getByText('The eye finds the jar first.')).toBeVisible();
  await expect(memPage.getByText('A bright strip on the right pulls away.')).toBeVisible();
  await memPage.screenshot({ path: path.join(SHOTS, 'member-2pts.png'), fullPage: true });
  await memPage.emulateMedia({ media: 'print' });
  await memPage.screenshot({ path: path.join(SHOTS, 'print-2pts.png'), fullPage: true });
  await memPage.emulateMedia({ media: 'screen' });
  await memCtx.close();

  const guest = await browser.newContext();
  const g = await guest.newPage();
  await g.setViewportSize({ width: 1440, height: 900 });
  await g.goto(share.url);
  await expect(g.getByText('Where the eye goes')).toBeVisible({ timeout: 45000 });
  await expect(g.getByText('The eye finds the jar first.')).toBeVisible();
  await g.screenshot({ path: path.join(SHOTS, 'share-2pts.png'), fullPage: true });
  await guest.close();
});

test('v3.6 retest of 8e179725 completes with min-2 Step 2', async ({ page }) => {
  const token = adminTok();
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
    sessionStorage.setItem('ar_critique_session', tok);
    localStorage.setItem('ar_critique_session_ls', tok);
  }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/academy/admin/critique-rules');
  await expect(page.getByRole('heading', { name: /Learning & rules/i })).toBeVisible({ timeout: 45000 });

  const before = await apiCall(page, { url: '/api/admin/critique-rules', token });
  expect(before.json.kpis?.live_version).toMatch(/v3\.4/);

  const start = await apiCall(page, {
    method: 'POST',
    url: '/api/admin/critique-rules',
    token,
    body: { action: 'test_draft', criteria_version_id: DRAFT, critique_ids: [ORIG], submit: false }
  });
  expect(start.ok, start.json?.error || JSON.stringify(start.json).slice(0, 400)).toBeTruthy();
  const batchId = start.json.batch_id;
  expect(batchId).toBeTruthy();
  expect(start.json.count).toBe(1);

  for (let remaining = 1; remaining > 0;) {
    const prep = await apiCall(page, {
      method: 'POST',
      url: '/api/admin/critiques',
      token,
      body: { action: 'prepare_batch', batch_id: batchId, limit: 1 }
    });
    expect(prep.ok).toBeTruthy();
    remaining = prep.json.remaining ?? 0;
  }
  const sub = await apiCall(page, {
    method: 'POST',
    url: '/api/admin/critiques',
    token,
    body: { action: 'submit_batch', batch_id: batchId }
  });
  expect(sub.ok, sub.json?.error || JSON.stringify(sub.json).slice(0, 300)).toBeTruthy();
  expect(sub.json.provider_id).toBeTruthy();

  let run;
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await apiCall(page, {
      method: 'POST',
      url: '/api/admin/critiques',
      token,
      body: { action: 'poll_batches', provider_id: sub.json.provider_id }
    });
    const st = await apiCall(page, {
      url: `/api/admin/critique-rules?view=test_export&batch_id=${encodeURIComponent(batchId)}`,
      token
    });
    run = st.json;
    if (run.run?.state === 'complete' || run.run?.state === 'failed') break;
    await page.waitForTimeout(8000);
  }
  expect(run?.run?.state, JSON.stringify(run?.pairs || run).slice(0, 500)).toBe('complete');
  const pair = (run.pairs || [])[0];
  expect(pair.retest_status).toBe('complete');
  expect(pair.original_critique_id).toBe(ORIG);

  const after = await apiCall(page, { url: '/api/admin/critique-rules', token });
  expect(after.json.kpis?.live_version).toMatch(/v3\.4/);

  const cost = Number(run.run.cost_gbp_incl_vat || 0);
  fs.writeFileSync(path.join(SHOTS, 'export.json'), JSON.stringify(run, null, 2));
  fs.writeFileSync(
    path.join(SHOTS, 'cost.txt'),
    `cost_gbp_incl_vat=${cost}\nlive=${after.json.kpis.live_version}\nbatch=${batchId}\nretest=${pair.retest_critique_id}\nstatus=${pair.retest_status}\nprovider=${run.provider_id || sub.json.provider_id}\n`
  );
  expect(LIVE ? cost : cost).toBeGreaterThan(0);
});
