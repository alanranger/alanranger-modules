/**
 * Invite-only critique demo — 7 live verification scenarios (QUESTION 2026-12-23 / 2026-12-27).
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';
import { harnessManifest } from '../scripts/critique-demo-harness-wipe.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { spendCritiqueCredit } = require('../lib/photo-critique/credits.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { wipeHarnessDemoData, sendOtp, verifyOtp, purgeExpired } = require('../lib/photo-critique/demo-invite.js');
const siteUrls = require('../lib/site-urls.js');
const { PATHS } = siteUrls;

const ADMIN_EMAIL = 'info@alanranger.com';
const base = process.env.PLAYWRIGHT_BASE_URL || 'https://alanranger-modules.vercel.app';
const LIVE = /alanranger-modules/.test(base);
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-23-critique-demo';
const fixture = path.join(root, 'tests/fixtures/wildlife-robin.jpg');
const runId = crypto.randomUUID().slice(0, 8);
const emailA = `pw-demo-a-${runId}+demo-pw@example.test`;
const emailB = `pw-demo-b-${runId}+demo-pw@example.test`;
const emailC = `pw-demo-c-${runId}+demo-pw@example.test`;
const emailD = `pw-demo-d-${runId}+demo-pw@example.test`;

test.describe.configure({ mode: 'serial' });
test.setTimeout(LIVE ? 25 * 60 * 1000 : 120_000);
fs.mkdirSync(SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: 'pw-demo-admin', email: ADMIN_EMAIL, isAdmin: true });
}

async function api(page, { method = 'GET', path: apiPath, token, body }) {
  const url = `${base.replace(/\/$/, '')}${apiPath}`;
  return page.evaluate(async ({ method, url, token, body }) => {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: token ? `Bearer ${token}` : undefined,
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 400) }; }
    return { ok: res.ok, status: res.status, json };
  }, { method, url, token, body });
}

async function schemaReady() {
  const { error } = await sb().from('critique_demo_invites').select('id').limit(1);
  return !error;
}

async function shot(page, name) {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.screenshot({ path: path.join(SHOTS, `${name}-375.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(SHOTS, `${name}-1280.png`), fullPage: true });
}

async function signInUi(page, inviteToken, email, name, { keepOnCode } = {}) {
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(inviteToken)}`);
  const first = (name || '').trim().split(/\s+/).filter(Boolean)[0];
  await expect(page.getByRole('heading', { name: first ? `Welcome, ${first}` : 'Welcome' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.getByRole('button', { name: /Email me a code/i }).click();
  await expect(page.getByLabel('Digit 1')).toBeVisible({ timeout: 20000 });
  let otp = null;
  for (let i = 0; i < 20; i += 1) {
    const { data: row } = await sb().from('critique_demo_invites').select('test_otp').eq('email', email).maybeSingle();
    if (row?.test_otp) { otp = row.test_otp; break; }
    await page.waitForTimeout(250);
  }
  expect(otp).toBeTruthy();
  if (keepOnCode) {
    await page.getByLabel('Digit 1').fill(otp);
    await shot(page, 'screen2-signin');
  } else {
    await page.getByLabel('Digit 1').fill(otp);
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 30000 });
  const session = new URL(page.url()).searchParams.get('session');
  expect(session).toMatch(/^critique_session\./);
  return session;
}

async function mockComplete(client, memberId, email, accountId, parentId) {
  const { data: row, error } = await client.from('critiques').insert({
    member_id: memberId,
    source: 'member',
    status: 'complete',
    intention: 'demo pw',
    parent_critique_id: parentId || null,
    critique: mockCritique({ intention: 'demo', genre: 'Landscape', route: 'A' })
  }).select('id').single();
  expect(error).toBeFalsy();
  await spendCritiqueCredit(client, { memberId, critiqueId: row.id, email });
  return row.id;
}

test.beforeAll(async () => {
  test.skip(!LIVE, 'Set PLAYWRIGHT_BASE_URL to alanranger-modules for live demo verification');
  test.skip(!(await schemaReady()), 'critique_demo_invites table missing — apply migration 20261227120000');
  test.skip(!fs.existsSync(fixture), 'wildlife-robin.jpg fixture missing');
  const before = await harnessManifest(sb());
  fs.writeFileSync(path.join(SHOTS, 'harness-manifest-before-run.json'), `${JSON.stringify(before, null, 2)}\n`);
  await wipeHarnessDemoData(sb());
});

test.afterAll(async () => {
  await wipeHarnessDemoData(sb());
  const after = await harnessManifest(sb());
  fs.writeFileSync(path.join(SHOTS, 'harness-manifest-after-run.json'), `${JSON.stringify(after, null, 2)}\n`);
});

test('1 admin invite → UI OTP → real critique → one re-edit → second re-edit refused', async ({ page }) => {
  const admin = adminTok();
  const created = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'create', name: 'Demo A', email: emailA, photos: 3, re_edits_per_photo: 1, access_days: 30 }
  });
  expect(created.ok, created.json?.error || 'create invite').toBeTruthy();
  const inviteToken = created.json.invite.token;
  const sessionA = await signInUi(page, inviteToken, emailA, 'Demo A', { keepOnCode: true });
  await shot(page, 'screen3-home');
  await page.setInputFiles('input[type="file"]', fixture);
  await page.getByRole('button', { name: /Upload photo/i }).click();
  await expect(page.getByText('Uploaded and ready.')).toBeVisible({ timeout: 120000 });
  await page.getByRole('button', { name: 'Continue to Step 4' }).click();
  await page.getByPlaceholder(/What made you stop/i).fill('direct stare in low winter light');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('[data-start-critique]').click();
  await page.waitForURL(/\/tools\/photo-critique\/[0-9a-f-]+/i, { timeout: 420000 });
  await page.getByText(/The one thing holding it back|Your critique|Main issue/i).first().waitFor({ timeout: 180000 });
  await shot(page, 'screen4-critique');
  const critiqueId = page.url().split('/').pop().split('?')[0];
  const { data: crit } = await sb().from('critiques').select('status,member_id').eq('id', critiqueId).single();
  expect(crit?.status).toBe('complete');
  await page.getByRole('link', { name: /Upload my re-edit/i }).click();
  await expect(page.getByText(/re-edit/i)).toBeVisible({ timeout: 15000 });
  await page.setInputFiles('input[type="file"]', fixture);
  await page.getByRole('button', { name: /Upload photo/i }).click();
  await expect(page.getByText('Uploaded and ready.')).toBeVisible({ timeout: 120000 });
  await page.locator('[data-start-critique]').click();
  await page.waitForURL(/\/tools\/photo-critique\/[0-9a-f-]+/i, { timeout: 420000 });
  await shot(page, 'screen5-reedit');
  const block = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/upload-urls',
    token: sessionA,
    body: { intention: 'another re-edit', genre: 'Landscape', edited: true, parent_critique_id: critiqueId }
  });
  expect(block.ok).toBeFalsy();
});

test('2 invitee A uses all photos — 6 debits and screen 6', async ({ page }) => {
  const client = sb();
  const { data: inv } = await client.from('critique_demo_invites').select('member_id,account_id').eq('email', emailA).single();
  for (let i = 0; i < 2; i += 1) {
    const orig = await mockComplete(client, inv.member_id, emailA, inv.account_id, null);
    await mockComplete(client, inv.member_id, emailA, inv.account_id, orig);
  }
  const { data: debits } = await client
    .from('credit_ledger')
    .select('id')
    .eq('account_id', inv.account_id)
    .eq('reason', 'critique_used');
  expect(debits.length).toBe(6);
  const { data: otherLedger } = await client.from('credit_ledger').select('reason').eq('account_id', inv.account_id);
  const reasons = new Set((otherLedger || []).map((r) => r.reason));
  expect(reasons.has('demo_invite')).toBe(true);
  expect(reasons.size).toBe(2);
  await sendOtp(client, (await client.from('critique_demo_invites').select('token').eq('email', emailA).single()).data.token, emailA);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp,token').eq('email', emailA).single();
  const verified = await verifyOtp(client, otpRow.token, emailA, otpRow.test_otp);
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}?session=${encodeURIComponent(verified.session)}&demo=1`);
  await expect(page.getByText(/used your demo/i)).toBeVisible({ timeout: 20000 });
  await shot(page, 'screen6-limit');
});

test('3 invitee B cannot see A critiques (API + UI list)', async ({ page }) => {
  const admin = adminTok();
  const created = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'create', name: 'Demo B', email: emailB, photos: 1, re_edits_per_photo: 0, access_days: 30 }
  });
  expect(created.ok).toBeTruthy();
  const { data: invA } = await sb().from('critique_demo_invites').select('member_id').eq('email', emailA).single();
  const { data: invB } = await sb().from('critique_demo_invites').select('token,member_id').eq('email', emailB).single();
  const tokB = mintSession({ memberId: invB.member_id, email: emailB });
  const list = await api(page, { method: 'GET', path: '/api/photo-critique/list', token: tokB });
  const ids = (list.json.items || list.json.critiques || []).map((c) => c.id);
  const { data: aRowsEarly } = await sb().from('critiques').select('id').eq('member_id', invA.member_id);
  for (const row of aRowsEarly || []) expect(ids).not.toContain(row.id);
  await signInUi(page, invB.token, emailB, 'Demo B');
  const { data: aRows } = await sb().from('critiques').select('id').eq('member_id', invA.member_id);
  for (const row of aRows || []) {
    expect(await page.getByText(row.id).count()).toBe(0);
  }
});

test('4 +1 photo +7 days + revoke touch only target invite', async ({ page }) => {
  const client = sb();
  const admin = adminTok();
  const created = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'create', name: 'Demo C', email: emailC, photos: 3, re_edits_per_photo: 1, access_days: 30 }
  });
  expect(created.ok).toBeTruthy();
  await sendOtp(client, created.json.invite.token, emailC);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('email', emailC).single();
  await verifyOtp(client, created.json.invite.token, emailC, otpRow.test_otp);
  const { data: inv } = await client
    .from('critique_demo_invites')
    .select('id,photos_allowed,access_expires_at,member_id,account_id')
    .eq('email', emailC)
    .single();
  const { data: invA } = await client.from('critique_demo_invites').select('account_id').eq('email', emailA).single();
  const { count: aLedgerBefore } = await client
    .from('credit_ledger')
    .select('id', { count: 'exact', head: true })
    .eq('account_id', invA.account_id);
  const addP = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'add_photo', invite_id: inv.id }
  });
  expect(addP.json.invite.photos_allowed).toBe(inv.photos_allowed + 1);
  const addD = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'add_days', invite_id: inv.id }
  });
  expect(new Date(addD.json.invite.access_expires_at) > new Date(inv.access_expires_at)).toBeTruthy();
  const rev = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'revoke', invite_id: inv.id }
  });
  expect(rev.json.invite.status).toBe('Revoked');
  const { count: aLedgerAfter } = await client.from('credit_ledger').select('id', { count: 'exact', head: true }).eq('account_id', invA.account_id);
  expect(aLedgerAfter).toBe(aLedgerBefore);
  const block = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/upload-urls',
    token: mintSession({ memberId: inv.member_id, email: emailC }),
    body: { intention: 'after revoke', genre: 'Landscape', edited: false }
  });
  expect(block.ok).toBeFalsy();
  await page.addInitScript((session) => {
    sessionStorage.setItem('ar_admin_session', session);
    localStorage.setItem('ar_admin_session_ls', session);
    sessionStorage.setItem('ar_admin_handoff_attempted', '1');
  }, admin);
  await page.goto(`${base}/academy/admin/critique-demo?session=${encodeURIComponent(admin)}`);
  await expect(page.getByText('Critique demo invites')).toBeVisible({ timeout: 20000 });
  await shot(page, 'admin');
  const memberTok = mintSession({ memberId: inv.member_id, email: emailC });
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}?session=${encodeURIComponent(memberTok)}&demo=1`);
  await expect(page.getByText(/revoked/i)).toBeVisible({ timeout: 20000 });
  await shot(page, 'revoked');
});

test('5 forced expiry deletes critiques; upload refused', async ({ page }) => {
  const client = sb();
  const admin = adminTok();
  const created = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'create', name: 'Demo D', email: emailD, photos: 1, re_edits_per_photo: 0, access_days: 30 }
  });
  expect(created.ok).toBeTruthy();
  await sendOtp(client, created.json.invite.token, emailD);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('email', emailD).single();
  const verified = await verifyOtp(client, created.json.invite.token, emailD, otpRow.test_otp);
  await mockComplete(client, verified.memberId, emailD, verified.invite.account_id, null);
  const { data: inv } = await client.from('critique_demo_invites').select('id,member_id').eq('email', emailD).single();
  const { count: before } = await client.from('critiques').select('id', { count: 'exact', head: true }).eq('member_id', inv.member_id);
  expect(before).toBe(1);
  await client.from('critique_demo_invites')
    .update({ access_expires_at: new Date(Date.now() - 60_000).toISOString(), revoked_at: null })
    .eq('id', inv.id);
  await purgeExpired(client);
  const { count: after } = await client.from('critiques').select('id', { count: 'exact', head: true }).eq('member_id', inv.member_id);
  expect(after).toBe(0);
  const block = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/upload-urls',
    token: mintSession({ memberId: inv.member_id, email: emailD }),
    body: { intention: 'expired', genre: 'Landscape', edited: false }
  });
  expect(block.ok).toBeFalsy();
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}?session=${encodeURIComponent(verified.session)}&demo=1`);
  await expect(page.getByText(/ended on|expired/i)).toBeVisible({ timeout: 20000 });
  await shot(page, 'expired');
});

test('6 demo members absent from ms_members_cache', async () => {
  const emails = [emailA, emailB, emailC, emailD];
  for (const email of emails) {
    const { data: inv } = await sb().from('critique_demo_invites').select('member_id').eq('email', email).maybeSingle();
    if (!inv?.member_id) continue;
    const { data } = await sb().from('ms_members_cache').select('member_id').eq('member_id', inv.member_id).maybeSingle();
    expect(data).toBeNull();
  }
});

test('7 harness manifest shows zero after wipe', async () => {
  await wipeHarnessDemoData(sb());
  const manifest = await harnessManifest(sb());
  expect(manifest.critique_demo_invites).toBe(0);
  expect(manifest.credit_accounts_demo_invite).toBe(0);
  expect(manifest.credit_ledger_demo_invite_grants).toBe(0);
  expect(manifest.credit_ledger_critique_used_debits).toBe(0);
  expect(manifest.critiques_member_id_demo_prefix).toBe(0);
});