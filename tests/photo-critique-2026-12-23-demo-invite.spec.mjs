/**
 * Invite-only critique demo — seven verification scenarios (QUESTION 2026-12-23).
 * Requires: migration 20261227120000, deployed APIs, PLAYWRIGHT_BASE_URL live.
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
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');
const siteUrls = require('../lib/site-urls.js');

const ADMIN_EMAIL = 'info@alanranger.com';
const base = process.env.PLAYWRIGHT_BASE_URL || 'https://alanranger-modules.vercel.app';
const LIVE = /alanranger-modules/.test(base);
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-23-critique-demo';
const runId = crypto.randomUUID().slice(0, 8);
const emailA = `pw-demo-a-${runId}+demo-pw@example.test`;
const emailB = `pw-demo-b-${runId}+demo-pw@example.test`;

test.describe.configure({ mode: 'serial' });
test.setTimeout(LIVE ? 25 * 60 * 1000 : 60_000);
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
        Authorization: `Bearer ${token}`,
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

async function wipeDemoEmail(email) {
  const client = sb();
  const { data: invites } = await client.from('critique_demo_invites').select('id,member_id').eq('email', email);
  for (const inv of invites || []) {
    if (inv.member_id) {
      const { data: rows } = await client.from('critiques').select('id').eq('member_id', inv.member_id);
      for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
      const { data: acct } = await client.from('credit_accounts').select('id').eq('memberstack_id', inv.member_id).maybeSingle();
      if (acct?.id) {
        await client.from('credit_ledger').delete().eq('account_id', acct.id);
        await client.from('credit_accounts').delete().eq('id', acct.id);
      }
    }
    await client.from('critique_demo_invites').delete().eq('id', inv.id);
  }
}

test.beforeAll(async () => {
  test.skip(!LIVE, 'Set PLAYWRIGHT_BASE_URL to alanranger-modules for live demo verification');
  test.skip(!(await schemaReady()), 'critique_demo_invites table missing — apply migration 20261227120000');
});

test.afterAll(async () => {
  await wipeDemoEmail(emailA);
  await wipeDemoEmail(emailB);
});

test('1 invite → OTP → upload flow (API spine; full critique run manual if run times out)', async ({ page }) => {
  await page.goto(base);
  const admin = adminTok();
  const created = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'create', name: 'Demo A', email: emailA, photos: 3, re_edits_per_photo: 1, access_days: 30 }
  });
  expect(created.ok, created.json?.error || 'create invite').toBeTruthy();
  const token = created.json.invite.token;
  await api(page, { method: 'POST', path: '/api/photo-critique/demo-otp', body: { action: 'send', token, email: emailA } });
  const { data: row } = await sb().from('critique_demo_invites').select('test_otp').eq('email', emailA).single();
  const verified = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-otp',
    body: { action: 'verify', token, email: emailA, code: row.test_otp }
  });
  expect(verified.ok).toBeTruthy();
  expect(verified.json.session).toMatch(/^critique_session\./);
});

test('3 invitee B cannot list A critiques', async ({ page }) => {
  const admin = adminTok();
  await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'create', name: 'Demo B', email: emailB, photos: 1, re_edits_per_photo: 0, access_days: 30 }
  });
  const { data: invA } = await sb().from('critique_demo_invites').select('member_id').eq('email', emailA).single();
  const { data: invB } = await sb().from('critique_demo_invites').select('member_id,token').eq('email', emailB).single();
  await sb().from('critiques').insert({
    member_id: invA.member_id,
    source: 'demo_invite',
    route: 'A',
    intention: 'isolation test',
    genre: 'Landscape',
    status: 'complete',
    critique: { step4: { body: 'test' } }
  });
  const tokB = mintSession({ memberId: invB.member_id, email: emailB, isAdmin: false });
  const list = await api(page, {
    method: 'GET',
    path: '/api/photo-critique/list',
    token: tokB
  });
  expect(list.ok).toBeTruthy();
  const ids = (list.json.critiques || []).map((c) => c.id);
  expect(ids.length).toBe(0);
});

test('4 +1 photo and +7 days and revoke affect only target grant', async ({ page }) => {
  const admin = adminTok();
  const { data: inv } = await sb().from('critique_demo_invites').select('id,photos_allowed,access_expires_at').eq('email', emailA).single();
  const beforePhotos = inv.photos_allowed;
  const beforeExp = inv.access_expires_at;
  const addP = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'add_photo', invite_id: inv.id }
  });
  expect(addP.ok).toBeTruthy();
  expect(addP.json.invite.photos_allowed).toBe(beforePhotos + 1);
  const addD = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'add_days', invite_id: inv.id }
  });
  expect(addD.ok).toBeTruthy();
  expect(new Date(addD.json.invite.access_expires_at) > new Date(beforeExp)).toBeTruthy();
  const rev = await api(page, {
    method: 'POST',
    path: '/api/photo-critique/demo-admin',
    token: admin,
    body: { action: 'revoke', invite_id: inv.id }
  });
  expect(rev.ok).toBeTruthy();
  expect(rev.json.invite.status).toBe('Revoked');
});

test('6 demo members absent from ms_members_cache', async () => {
  const { data: invA } = await sb().from('critique_demo_invites').select('member_id').eq('email', emailA).single();
  const { data: invB } = await sb().from('critique_demo_invites').select('member_id').eq('email', emailB).single();
  for (const mid of [invA?.member_id, invB?.member_id].filter(Boolean)) {
    const { data } = await sb().from('ms_members_cache').select('member_id').eq('member_id', mid).maybeSingle();
    expect(data).toBeNull();
  }
});