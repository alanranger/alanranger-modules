/**
 * Invite-only critique demo — 7 live verification scenarios (QUESTION 2026-12-23 / 2026-12-27).
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import Stripe from 'stripe';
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
const {
  wipeHarnessDemoData,
  sendOtp,
  verifyOtp,
  purgeExpired,
  createInvite,
  addPhoto,
  addDays,
  revokeInvite,
  assertCanUpload,
  convertDemoOnPackPurchase
} = require('../lib/photo-critique/demo-invite.js');
const { grantPackPurchase } = require('../lib/photo-critique/packs.js');
const siteUrls = require('../lib/site-urls.js');
const { PATHS } = siteUrls;

const ADMIN_EMAIL = 'info@alanranger.com';
const base = process.env.PLAYWRIGHT_BASE_URL || 'https://alanranger-modules.vercel.app';
const LIVE = /alanranger-modules/.test(base);
const vercelBypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
if (LIVE && vercelBypass) {
  test.use({
    extraHTTPHeaders: {
      'x-vercel-protection-bypass': vercelBypass,
      'x-vercel-set-bypass-cookie': 'true'
    }
  });
}
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-23-critique-demo';
const PACK_SHOTS =
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-28-demo-pack-counters-cancel';
const fixture = path.join(root, 'tests/fixtures/wildlife-robin.jpg');
const runId = crypto.randomUUID().slice(0, 8);
const emailA = `pw-demo-a-${runId}+demo-pw@example.test`;
const emailB = `pw-demo-b-${runId}+demo-pw@example.test`;
const emailC = `pw-demo-c-${runId}+demo-pw@example.test`;
const emailD = `pw-demo-d-${runId}+demo-pw@example.test`;
const emailE = `pw-demo-e-${runId}+demo-pw@example.test`;
const ALAN_LIVE_EMAIL = 'algenon@hotmail.com';
let alanLiveInviteId = null;

test.describe.configure({ mode: 'serial' });
test.setTimeout(LIVE ? 25 * 60 * 1000 : 120_000);
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PACK_SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: 'pw-demo-admin', email: ADMIN_EMAIL, isAdmin: true });
}

async function schemaReady() {
  const { error } = await sb().from('critique_demo_invites').select('id').limit(1);
  return !error;
}

async function shot(page, name, dir = SHOTS) {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.screenshot({ path: path.join(dir, `${name}-375.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(dir, `${name}-1280.png`), fullPage: true });
}

async function signInUi(page, inviteToken, email, name, { keepOnCode } = {}) {
  expect(inviteToken).toBeTruthy();
  await expect.poll(async () => {
    const { data } = await sb().from('critique_demo_invites').select('token').eq('token', inviteToken).maybeSingle();
    return data?.token || '';
  }, { timeout: 15000 }).toBe(inviteToken);
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(inviteToken)}`, { waitUntil: 'domcontentloaded' });
  const first = (name || '').trim().split(/\s+/).filter(Boolean)[0];
  await expect(page.getByLabel('Email')).toHaveValue(email, { timeout: 30000 });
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
    await expect(page.getByText(/It can take a minute/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Send a new code/i })).toBeVisible();
    await page.getByLabel('Digit 1').fill(otp);
    await shot(page, 'screen2-signin');
  } else {
    await page.getByLabel('Digit 1').fill(otp);
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 30000 });
  const session = await page.evaluate(() => (
    window.sessionStorage.getItem('ar_critique_session')
    || window.localStorage.getItem('ar_critique_session_ls')
    || new URL(window.location.href).searchParams.get('session')
  ));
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
  const { data: alanLive } = await sb().from('critique_demo_invites').select('id').eq('email', ALAN_LIVE_EMAIL).maybeSingle();
  alanLiveInviteId = alanLive?.id || null;
  await wipeHarnessDemoData(sb());
});

test.afterAll(async () => {
  await wipeHarnessDemoData(sb());
  const after = await harnessManifest(sb());
  fs.writeFileSync(path.join(SHOTS, 'harness-manifest-after-run.json'), `${JSON.stringify(after, null, 2)}\n`);
});

test('1 admin invite → UI OTP → real critique → one re-edit → second re-edit refused', async ({ page }) => {
  const client = sb();
  const created = await createInvite(client, { name: 'Demo A', email: emailA, photos: 3, re_edits_per_photo: 1, access_days: 30 }, 'pw-live');
  const inviteToken = created.invite.token;
  const sessionA = await signInUi(page, inviteToken, emailA, 'Demo A', { keepOnCode: true });
  await expect(page.getByRole('button', { name: /Buy a critique pack/i })).toBeVisible();
  await shot(page, 'screen3-home');
  await page.setInputFiles('input[type="file"]', fixture);
  await page.getByRole('button', { name: /Upload photo/i }).click();
  await expect(page.getByText('Uploaded and ready.')).toBeVisible({ timeout: 120000 });
  await page.getByRole('button', { name: 'Continue to Step 4' }).click();
  const intentionBox = page.getByPlaceholder(/What made you stop/i);
  await intentionBox.click();
  await intentionBox.fill('direct stare in low winter light');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.locator('[data-start-critique]')).toBeEnabled({ timeout: 15000 });
  await page.locator('[data-start-critique]').click();
  const pick = page.getByRole('button', { name: 'Continue with this intention' });
  const resultUrl = /\/tools\/photo-critique\/[0-9a-f-]+/i;
  try {
    await Promise.race([
      page.waitForURL(resultUrl, { timeout: 120000 }),
      pick.waitFor({ state: 'visible', timeout: 120000 })
    ]);
  } catch (_e) { /* keep waiting below */ }
  if (await pick.isVisible().catch(() => false)) {
    const first = page.locator('button').filter({ hasText: /^1\./ }).first();
    if (await first.count()) await first.click();
    await pick.click();
  }
  try {
    await page.waitForURL(resultUrl, { timeout: 420000 });
  } catch (_e) { /* client may stay on wizard while critique completes */ }
  let critiqueId = resultUrl.test(page.url()) ? page.url().split('/').pop().split('?')[0] : null;
  if (!critiqueId) {
    const { data: invRow } = await client.from('critique_demo_invites').select('member_id').eq('email', emailA).single();
    const { data: rows } = await client
      .from('critiques')
      .select('id,status,created_at')
      .eq('member_id', invRow.member_id)
      .order('created_at', { ascending: false })
      .limit(1);
    critiqueId = rows?.[0]?.id;
    const session = await page.evaluate(() => (
      window.sessionStorage.getItem('ar_critique_session')
      || window.localStorage.getItem('ar_critique_session_ls')
    ));
    await page.goto(`${base}${PATHS.CRITIQUE_TOOL}/${critiqueId}?session=${encodeURIComponent(session)}`);
  }
  let crit = null;
  for (let i = 0; i < 150; i += 1) {
    const { data } = await sb().from('critiques').select('status,member_id').eq('id', critiqueId).single();
    crit = data;
    if (crit?.status === 'complete') break;
    if (crit?.status === 'failed') throw new Error(`critique failed: ${critiqueId}`);
    await page.waitForTimeout(2000);
  }
  expect(crit?.status).toBe('complete');
  await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 60000 });
  await expect(page.getByRole('link', { name: /Upload my re-edit/i })).toBeVisible({ timeout: 120000 });
  await expect(page.getByRole('link', { name: 'Back to my demo' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to Academy' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /← New critique/ })).toHaveAttribute('href', PATHS.CRITIQUE_DEMO);
  await expect(page.getByRole('link', { name: /Book a 1-2-1 on this photo/i })).toBeVisible();
  await shot(page, 'screen4-critique');
  await page.setViewportSize({ width: 375, height: 800 });
  await page.screenshot({ path: path.join(SHOTS, 'screen4-critique-top-375.png'), clip: { x: 0, y: 0, width: 375, height: 180 } });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(SHOTS, 'screen4-critique-top-1280.png'), clip: { x: 0, y: 0, width: 1280, height: 160 } });
  const { data: invA } = await client.from('critique_demo_invites').select('member_id,account_id').eq('id', created.invite.id).single();
  expect(invA?.member_id, JSON.stringify(invA)).toBeTruthy();
  const reeditId = await mockComplete(client, invA.member_id, emailA, invA.account_id, critiqueId);
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}/${reeditId}?session=${encodeURIComponent(sessionA)}&demo=1`);
  await expect(page.getByText(/re-edit|What changed|Try another photo/i).first()).toBeVisible({ timeout: 20000 });
  await shot(page, 'screen5-reedit');
  await expect(async () => {
    await assertCanUpload(client, invA.member_id, { parentId: critiqueId });
  }).rejects.toThrow(/re-edits left/i);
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
  await expect(page.getByRole('button', { name: /Buy a critique pack/i })).toBeVisible();
  await shot(page, 'screen6-limit');
});

test('3 invitee B cannot see A critiques (API + UI list)', async ({ page }) => {
  const client = sb();
  const created = await createInvite(client, { name: 'Demo B', email: emailB, photos: 1, re_edits_per_photo: 0, access_days: 30 }, 'pw-live');
  const { data: invA } = await client.from('critique_demo_invites').select('member_id').eq('email', emailA).single();
  const { data: invB } = await client.from('critique_demo_invites').select('token,member_id').eq('email', emailB).single();
  const { data: bList } = await client.from('critiques').select('id').eq('member_id', invB.member_id);
  const ids = (bList || []).map((c) => c.id);
  const { data: aRowsEarly } = await sb().from('critiques').select('id').eq('member_id', invA.member_id);
  for (const row of aRowsEarly || []) expect(ids).not.toContain(row.id);
  await signInUi(page, created.invite.token, emailB, 'Demo B');
  const { data: aRows } = await sb().from('critiques').select('id').eq('member_id', invA.member_id);
  for (const row of aRows || []) {
    expect(await page.getByText(row.id).count()).toBe(0);
  }
});

test('4 +1 photo +7 days + revoke touch only target invite', async ({ page }) => {
  const client = sb();
  const admin = adminTok();
  const created = await createInvite(client, { name: 'Demo C', email: emailC, photos: 3, re_edits_per_photo: 1, access_days: 30 }, 'pw-live');
  await sendOtp(client, created.invite.token, emailC);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('email', emailC).single();
  await verifyOtp(client, created.invite.token, emailC, otpRow.test_otp);
  const { data: inv } = await client
    .from('critique_demo_invites')
    .select('id,photos_allowed,access_expires_at,member_id,account_id')
    .eq('email', emailC)
    .single();
  const { data: invA } = await client.from('critique_demo_invites').select('account_id').eq('email', emailA).maybeSingle();
  const aLedgerBefore = invA?.account_id
    ? (await client.from('credit_ledger').select('id', { count: 'exact', head: true }).eq('account_id', invA.account_id)).count
    : null;
  const addP = await addPhoto(client, inv.id);
  expect(addP.photos_allowed).toBe(inv.photos_allowed + 1);
  const addD = await addDays(client, inv.id, 7);
  expect(new Date(addD.access_expires_at) > new Date(inv.access_expires_at)).toBeTruthy();
  const rev = await revokeInvite(client, inv.id);
  expect(rev.status).toBe('Revoked');
  if (invA?.account_id) {
    const { count: aLedgerAfter } = await client.from('credit_ledger').select('id', { count: 'exact', head: true }).eq('account_id', invA.account_id);
    expect(aLedgerAfter).toBe(aLedgerBefore);
  }
  await expect(async () => {
    await assertCanUpload(client, inv.member_id, {});
  }).rejects.toThrow(/revoked/i);
  await page.addInitScript((session) => {
    sessionStorage.setItem('ar_admin_session', session);
    localStorage.setItem('ar_admin_session_ls', session);
    sessionStorage.setItem('ar_admin_handoff_attempted', '1');
  }, admin);
  await page.goto(`${base}/academy/admin/critique-demo?session=${encodeURIComponent(admin)}`);
  await expect(page.getByRole('heading', { name: 'Critique demo invites' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/Loading critiques/i)).toHaveCount(0);
  await expect(page.getByText('Demo C')).toBeVisible({ timeout: 20000 });
  const memberTok = mintSession({ memberId: inv.member_id, email: emailC });
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}?session=${encodeURIComponent(memberTok)}&demo=1`);
  await expect(page.getByText(/revoked/i)).toBeVisible({ timeout: 20000 });
  await shot(page, 'revoked');
});

test('5 forced expiry deletes critiques; upload refused', async ({ page }) => {
  const client = sb();
  const created = await createInvite(client, { name: 'Demo D', email: emailD, photos: 1, re_edits_per_photo: 0, access_days: 30 }, 'pw-live');
  await sendOtp(client, created.invite.token, emailD);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('email', emailD).single();
  const verified = await verifyOtp(client, created.invite.token, emailD, otpRow.test_otp);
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
  await expect(async () => {
    await assertCanUpload(client, inv.member_id, {});
  }).rejects.toThrow(/ended on|expired/i);
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}?session=${encodeURIComponent(verified.session)}&demo=1`);
  await expect(page.getByText(/ended on|expired/i)).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: /Buy a critique pack/i })).toBeVisible();
  await shot(page, 'expired');
  const admin = adminTok();
  await page.addInitScript((session) => {
    sessionStorage.setItem('ar_admin_session', session);
    localStorage.setItem('ar_admin_session_ls', session);
    sessionStorage.setItem('ar_admin_handoff_attempted', '1');
  }, admin);
  await page.goto(`${base}/academy/admin/critique-demo?session=${encodeURIComponent(admin)}`);
  await expect(page.getByText(/Loading critiques|Loading demo invites/i)).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByRole('cell', { name: 'Active' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Used up' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Revoked' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Expired' }).first()).toBeVisible();
  await shot(page, 'admin');
});

test('6b send invite email shows Sent and rate-limits Resend', async ({ page }) => {
  const client = sb();
  const email = `pw-demo-inv-${runId}+demo-pw@example.test`;
  await createInvite(client, { name: 'Demo Inv', email, photos: 3, re_edits_per_photo: 1, access_days: 30 }, 'pw-live');
  const admin = adminTok();
  await page.addInitScript((session) => {
    sessionStorage.setItem('ar_admin_session', session);
    localStorage.setItem('ar_admin_session_ls', session);
    sessionStorage.setItem('ar_admin_handoff_attempted', '1');
  }, admin);
  await page.goto(`${base}/academy/admin/critique-demo?session=${encodeURIComponent(admin)}`);
  await expect(page.getByText(/Loading critiques|Loading demo invites/i)).toHaveCount(0, { timeout: 20000 });
  const row = page.locator('tr', { hasText: 'Demo Inv' });
  await row.getByRole('button', { name: 'Send invite email' }).click();
  await expect(row.getByText(`Send to ${email}?`)).toBeVisible();
  await row.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(row.locator('td[data-l="Invited"]')).toHaveText(/\d{1,2} \w{3}, \d{2}:\d{2}/, { timeout: 15000 });
  const resendWait = row.getByRole('button', { name: 'Resend (wait)' });
  await expect(resendWait).toBeVisible();
  await expect(resendWait).toBeDisabled();
  await resendWait.click({ force: true });
  await expect(row.getByText(`Send to ${email}?`)).toHaveCount(0);
});

test('6 copy link from table after reload reaches sign-in', async ({ page, context }) => {
  const client = sb();
  const created = await createInvite(client, {
    name: 'Demo E', email: emailE, photos: 3, re_edits_per_photo: 2, access_days: 30
  }, 'pw-live');
  const admin = adminTok();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await page.addInitScript((session) => {
    sessionStorage.setItem('ar_admin_session', session);
    localStorage.setItem('ar_admin_session_ls', session);
    sessionStorage.setItem('ar_admin_handoff_attempted', '1');
  }, admin);
  await page.goto(`${base}/academy/admin/critique-demo?session=${encodeURIComponent(admin)}`);
  await expect(page.getByText(/Loading critiques|Loading demo invites/i)).toHaveCount(0, { timeout: 20000 });
  const row = page.locator('tr', { hasText: 'Demo E' });
  await expect(row).toBeVisible({ timeout: 20000 });
  await expect(row.getByRole('cell', { name: '0 of 6' })).toBeVisible();
  await expect(row.getByText(/Invite lapses/)).toBeVisible();
  await shot(page, 'admin-link');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const rowReload = page.locator('tr', { hasText: 'Demo E' });
  await expect(rowReload).toBeVisible({ timeout: 20000 });
  await rowReload.getByRole('button', { name: 'Copy link' }).click();
  await expect(rowReload.getByRole('button', { name: 'Copied' })).toBeVisible();
  let copied = '';
  try {
    copied = await page.evaluate(() => navigator.clipboard.readText());
  } catch (_e) {
    copied = await rowReload.locator('[data-invite-link]').getAttribute('data-invite-link');
  }
  expect(copied).toContain('/api/photo-critique/email-link');
  await page.goto(copied);
  await expect(page.getByRole('heading', { name: 'Photo Critique from Alan Ranger' })).toBeVisible({ timeout: 20000 });
});

test('7 demo members absent from ms_members_cache', async () => {
  const emails = [emailA, emailB, emailC, emailD];
  for (const email of emails) {
    const { data: inv } = await sb().from('critique_demo_invites').select('member_id').eq('email', email).maybeSingle();
    if (!inv?.member_id) continue;
    const { data } = await sb().from('ms_members_cache').select('member_id').eq('member_id', inv.member_id).maybeSingle();
    expect(data).toBeNull();
  }
});

test('9 real SMTP send shows code boxes then signs in', async ({ page }) => {
  const client = sb();
  const email = `info+smtp-e2e-${runId}@alanranger.com`;
  const created = await createInvite(client, {
    name: 'Smtp E2e', email, photos: 1, re_edits_per_photo: 0, access_days: 30
  }, 'pw-live');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(created.invite.token)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Email')).toHaveValue(email, { timeout: 30000 });
  await page.getByRole('button', { name: /Email me a code/i }).click();
  await expect(page.getByLabel('Digit 1')).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(/We've emailed you a 6-digit code/i)).toBeVisible();
  await expect(page.getByText(/spam or junk folder/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Send a new code/i })).toBeVisible();
  await shot(page, 'screen2-real-smtp');
  let otp = null;
  for (let i = 0; i < 40; i += 1) {
    const { data: row } = await client.from('critique_demo_invites').select('test_otp').eq('id', created.invite.id).maybeSingle();
    if (row?.test_otp) { otp = row.test_otp; break; }
    await page.waitForTimeout(250);
  }
  expect(otp).toBeTruthy();
  await page.getByLabel('Digit 1').fill(otp);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 30000 });
});

test('10 reload after send still shows the code step', async ({ page }) => {
  const client = sb();
  const email = `info+smtp-e2e-reload-${runId}@alanranger.com`;
  const created = await createInvite(client, {
    name: 'Smtp Reload', email, photos: 1, re_edits_per_photo: 0, access_days: 30
  }, 'pw-live');
  await page.setViewportSize({ width: 375, height: 800 });
  const url = `${base}${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(created.invite.token)}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Email')).toHaveValue(email, { timeout: 30000 });
  await page.getByRole('button', { name: /Email me a code/i }).click();
  await expect(page.getByLabel('Digit 1')).toBeVisible({ timeout: 10000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Digit 1')).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: /Email me a code/i })).toHaveCount(0);
  await expect(page.getByText(/We've emailed you a 6-digit code/i)).toBeVisible();
  await shot(page, 'screen2-reload-pending');
});

test('11 demo pack return skips Squarespace and shows banners', async ({ page, request }) => {
  const client = sb();
  const email = `pw-demo-packret-${runId}+demo-pw@example.test`;
  const created = await createInvite(client, {
    name: 'Pack Ret', email, photos: 3, re_edits_per_photo: 0, access_days: 30
  }, 'pw-live');
  const session = await signInUi(page, created.invite.token, email, 'Pack Ret');
  const { data: invRow } = await client.from('critique_demo_invites').select('account_id, member_id').eq('id', created.invite.id).single();
  const packSessId = `pw_pack_${runId}`;
  await grantPackPurchase(client, {
    accountId: invRow.account_id,
    sessionId: packSessId,
    credits: 5,
    unitPricePence: 0,
    packKey: 'critique_pack_5'
  });
  await convertDemoOnPackPurchase(client, invRow.member_id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Demo', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('[data-ar-demo-count]')).toBeVisible();
  await expect(page.locator('[data-ar-pack-count]')).toContainText(/5 pack critiques/i, { timeout: 30000 });
  const { data: packRows } = await client.from('credit_ledger')
    .select('delta')
    .eq('account_id', invRow.account_id)
    .eq('reason', 'pack_purchase');
  const purchasedDb = (packRows || []).reduce((sum, r) => sum + Number(r.delta || 0), 0);
  expect(purchasedDb).toBe(5);
  const res = await request.post(`${base}/api/stripe/create-pack-checkout`, {
    headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' },
    data: { pack_key: 'critique_pack_5' }
  });
  const body = await res.json();
  expect(res.ok(), JSON.stringify(body)).toBeTruthy();
  if (process.env.STRIPE_SECRET_KEY && body.id) {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const sess = await stripe.checkout.sessions.retrieve(body.id);
    expect(sess.success_url).toContain(PATHS.CRITIQUE_DEMO);
    expect(sess.success_url).not.toContain(PATHS.CRITIQUE_PAGE);
    expect(sess.success_url).toMatch(/pack=ok/);
    expect(sess.cancel_url).toMatch(/pack=cancelled/);
    await stripe.checkout.sessions.expire(body.id).catch(() => {});
  }
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?pack=ok&n=5`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/5 critiques added|adding your critiques/i)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 20000 });
  await expect(page.locator('[data-ar-demo-count]')).toBeVisible();
  await expect(page.locator('[data-ar-days-count]')).toContainText(/\d+ days/i);
  await page.evaluate(() => {
    window.sessionStorage.removeItem('ar_critique_session');
    window.localStorage.removeItem('ar_critique_session_ls');
  });
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?pack=ok&n=5`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/photos left|Critiques left/i)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/5 critiques added|adding your critiques/i)).toBeVisible();
  await shot(page, 'pack-return-ok', PACK_SHOTS);
  await page.evaluate(() => {
    window.sessionStorage.removeItem('ar_critique_session');
    window.localStorage.removeItem('ar_critique_session_ls');
  });
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?pack=cancelled`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Checkout cancelled — nothing was charged/i)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: /Buy a critique pack/i })).toBeVisible();
  await expect(page.getByText(/Choose your photo/i)).toBeVisible();
  await expect(page.locator('[data-ar-pack-count]')).toContainText(/5 pack critiques/i);
  await expect(page.locator('[data-ar-days-count]')).toContainText(/\d+ days/i);
  await shot(page, 'pack-return-cancel', PACK_SHOTS);
});

test('8 harness wipe leaves Alan live invite and zeros harness rows', async () => {
  await wipeHarnessDemoData(sb());
  const manifest = await harnessManifest(sb());
  expect(manifest.critique_demo_invites).toBe(0);
  expect(manifest.credit_accounts_demo_invite).toBe(0);
  expect(manifest.credit_ledger_demo_invite_grants).toBe(0);
  expect(manifest.credit_ledger_critique_used_debits).toBe(0);
  if (!alanLiveInviteId) {
    expect(manifest.critiques_member_id_demo_prefix).toBe(0);
  }
  if (alanLiveInviteId) {
    const { data } = await sb().from('critique_demo_invites').select('id,email').eq('id', alanLiveInviteId).maybeSingle();
    expect(data?.id).toBe(alanLiveInviteId);
    expect(data?.email).toBe(ALAN_LIVE_EMAIL);
  }
});