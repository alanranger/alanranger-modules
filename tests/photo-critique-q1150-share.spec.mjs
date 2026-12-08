/**
 * Q1150 — admin-only read-only share link.
 * Throwaway mintSession + mock critiques only. No AI spend. No emails.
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

const MEMBER = `pw-q1150-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_ID = 'pw-q1150-admin';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1150-share-link';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: ADMIN_ID, email: 'info@alanranger.com', isAdmin: true });
}

function memberTok() {
  return mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` });
}

async function seedComplete() {
  const client = sb();
  const body = mockCritique({ intention: 'q1150 share quiet light', genre: 'Landscape' });
  body.step4.where = { x: 82, y: 48 };
  body.step2.points[3].where = { x: 86, y: 44 };
  const { data: row, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'member',
    route: 'A',
    intention: 'q1150 share quiet light',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    critique: body
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  await saveDisplayCopy(client, row.id, fs.readFileSync(fixture));
  return row.id;
}

async function wipe() {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
}

test.afterAll(async () => { await wipe(); });

async function adminShareJson(page, id, method, token) {
  return page.evaluate(async ({ id, method, token }) => {
    const res = await fetch(`/api/photo-critique/${encodeURIComponent(id)}/share`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    });
    return { ok: res.ok, status: res.status, json: await res.json() };
  }, { id, method, token });
}

test('admin share link: copy, public page, revoke, member hidden, no PII', async ({ page, browser }) => {
  test.skip(!LIVE, 'Share APIs are the Vercel /api tree');
  const token = adminTok();
  const id = await seedComplete();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  await page.goto(`/academy/admin/critiques/${id}?session=${encodeURIComponent(token)}`);
  await expect(page.getByRole('button', { name: 'Share link' })).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Share link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: 'Stop sharing' })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'admin-link-copied.png'), fullPage: true });

  const created = await adminShareJson(page, id, 'POST', token);
  expect(created.ok, JSON.stringify(created.json)).toBeTruthy();
  const first = created.json;
  const reused = await adminShareJson(page, id, 'POST', token);
  expect(reused.json.token).toBe(first.token);
  expect(first.url).toMatch(/\/tools\/photo-critique\/share\//);

  const guest = await browser.newContext({ hasTouch: true });
  const g = await guest.newPage();
  await g.setViewportSize({ width: 1440, height: 900 });
  await g.goto(first.url);
  await expect(g.getByText('q1150 share quiet light', { exact: true })).toBeVisible({ timeout: 30000 });
  const pub = await g.evaluate(async (shareToken) => {
    const res = await fetch(`/api/photo-critique/share/${encodeURIComponent(shareToken)}`);
    return { ok: res.ok, json: await res.json() };
  }, first.token);
  expect(pub.ok, JSON.stringify(pub.json)).toBeTruthy();
  const blob = JSON.stringify(pub.json);
  expect(blob).not.toMatch(/member_id/);
  expect(blob).not.toMatch(/cost_pence/);
  expect(blob.toLowerCase()).not.toMatch(/@example\.test|info@alanranger/);
  await expect(g.getByText('At a glance', { exact: true })).toBeVisible();
  await expect(g.getByRole('button', { name: /Zoom/i }).first()).toBeVisible();
  await expect(g.getByText('Was this critique right')).toHaveCount(0);
  await expect(g.getByText('Circle something')).toHaveCount(0);
  await expect(g.getByText('← New critique')).toHaveCount(0);
  const marker = g.locator('div[data-testid^="mf-marker-"]').first();
  await marker.hover();
  await expect(marker.locator('[data-testid="mf-marker-tip"]')).toBeVisible();
  const wideOverflow = await g.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  expect(wideOverflow).toBeFalsy();
  await g.screenshot({ path: path.join(SHOTS, 'shared-1440.png'), fullPage: true });

  await g.setViewportSize({ width: 390, height: 844 });
  const phoneMarker = g.locator('div[data-testid^="mf-marker-"]').first();
  await phoneMarker.scrollIntoViewIfNeeded();
  await phoneMarker.click();
  await expect(phoneMarker.locator('[data-testid="mf-marker-tip"]')).toBeVisible();
  const narrowOverflow = await g.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  expect(narrowOverflow).toBeFalsy();
  await g.screenshot({ path: path.join(SHOTS, 'shared-390.png'), fullPage: true });
  await guest.close();

  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await expect(page.getByRole('button', { name: 'Share link' })).toBeVisible({ timeout: 15000 });

  const dead = await browser.newContext();
  const d = await dead.newPage();
  await d.goto(first.url);
  await expect(d.getByText('This shared critique is no longer available.')).toBeVisible({ timeout: 30000 });
  await d.screenshot({ path: path.join(SHOTS, 'revoked.png'), fullPage: true });
  await dead.close();

  const mem = memberTok();
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual' }
  }, { onConflict: 'member_id' });
  const memCtx = await browser.newContext();
  const mp = await memCtx.newPage();
  await mp.addInitScript((a) => {
    localStorage.setItem('ar_critique_session_ls', a.tok);
    sessionStorage.setItem('ar_critique_session', a.tok);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    sessionStorage.setItem('ar_critique_bound', a.memberId);
    localStorage.removeItem('ar_admin_session_ls');
    sessionStorage.removeItem('ar_admin_session');
  }, { tok: mem, memberId: MEMBER });
  await mp.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(mem)}`);
  await expect(mp.getByText('q1150 share quiet light', { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(mp.getByRole('button', { name: 'Share link' })).toHaveCount(0);
  await memCtx.close();
});
