/**
 * Q1220 — photo + points sit under At a glance on member and share pages.
 * Throwaway pw- critiques only. No AI spend. No emails.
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
const { randomBytes } = require('node:crypto');
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q1220-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1220-glance-order';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function memberTok() {
  return mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` });
}

async function seedComplete() {
  const client = sb();
  const body = mockCritique({ intention: 'q1220 quiet light order', genre: 'Landscape' });
  body.step4.where = { x: 82, y: 48 };
  body.step2.points[3].where = { x: 86, y: 44 };
  const { data: row, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'member',
    route: 'A',
    intention: 'q1220 quiet light order',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    critique: body
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  await saveDisplayCopy(client, row.id, fs.readFileSync(fixture));
  const token = randomBytes(16).toString('base64url');
  const { error: sErr } = await client.from('critique_shares').insert({
    critique_id: row.id,
    token,
    created_by: MEMBER
  });
  expect(sErr, sErr?.message || 'share').toBeFalsy();
  return { id: row.id, shareUrl: `/tools/photo-critique/share/${token}` };
}

async function wipe() {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) {
    await client.from('critique_member_feedback').delete().eq('critique_id', r.id);
    await client.from('critique_shares').delete().eq('critique_id', r.id);
    await deleteCritiqueAndStorage(client, r.id);
  }
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
}

async function assertOrder(page) {
  const glance = page.getByText('At a glance', { exact: true });
  const panel = page.getByTestId('mf-panel');
  const steps = page.getByText('Your review, step by step', { exact: true });
  await expect(glance).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(steps).toBeVisible();
  const [g, p, s] = await Promise.all([glance.boundingBox(), panel.boundingBox(), steps.boundingBox()]);
  expect(g.y).toBeLessThan(p.y);
  expect(p.y).toBeLessThan(s.y);
}

async function assertNoOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  expect(overflow).toBeFalsy();
}

async function clickMarkerHighlightsCard(page) {
  const panel = page.getByTestId('mf-panel');
  const marker = panel.locator('div[data-testid^="mf-marker-"]').first();
  await marker.scrollIntoViewIfNeeded();
  const n = await marker.getAttribute('data-n');
  await marker.click();
  await expect(panel.locator(`[data-mf-card="${n}"]`)).toHaveClass(/sel-pt/);
}

test.afterAll(async () => { await wipe(); });

test('member and share: points sit under At a glance; marker highlight; feedback saves', async ({ page, browser }) => {
  test.skip(!LIVE, 'Share APIs are the Vercel /api tree');
  const { id, shareUrl } = await seedComplete();
  const mem = memberTok();
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual' }
  }, { onConflict: 'member_id' });
  await page.addInitScript((a) => {
    localStorage.setItem('ar_critique_session_ls', a.tok);
    sessionStorage.setItem('ar_critique_session', a.tok);
    sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    sessionStorage.setItem('ar_critique_bound', a.memberId);
    localStorage.removeItem('ar_admin_session_ls');
    sessionStorage.removeItem('ar_admin_session');
  }, { tok: mem, memberId: MEMBER });
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(mem)}`);
  await expect(page.getByText('Was this critique right?')).toBeVisible({ timeout: 30000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertOrder(page);
  await clickMarkerHighlightsCard(page);
  await assertNoOverflow(page);
  await page.screenshot({ path: path.join(SHOTS, 'member-1440.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await assertOrder(page);
  await assertNoOverflow(page);
  await page.screenshot({ path: path.join(SHOTS, 'member-390.png'), fullPage: true });

  await page.getByTestId('mf-useful-quite').click();
  await page.getByTestId('mf-send').click();
  await expect(page.getByTestId('mf-thanks')).toBeVisible({ timeout: 15000 });
  const { data: fb } = await sb().from('critique_member_feedback').select('usefulness, member_id').eq('critique_id', id);
  expect(fb?.length).toBe(1);
  expect(fb[0].usefulness).toBe('quite');
  expect(fb[0].member_id).toBe(MEMBER);

  const guest = await browser.newContext({ hasTouch: true });
  const g = await guest.newPage();
  await g.setViewportSize({ width: 1440, height: 900 });
  await g.goto(shareUrl);
  await expect(g.getByText('The points to look at')).toBeVisible({ timeout: 30000 });
  await expect(g.getByText('Was this critique right')).toHaveCount(0);
  await expect(g.getByText('✓ Agree')).toHaveCount(0);
  await assertOrder(g);
  await clickMarkerHighlightsCard(g);
  await assertNoOverflow(g);
  await g.screenshot({ path: path.join(SHOTS, 'share-1440.png'), fullPage: true });

  await g.setViewportSize({ width: 390, height: 844 });
  await assertOrder(g);
  await assertNoOverflow(g);
  await g.screenshot({ path: path.join(SHOTS, 'share-390.png'), fullPage: true });
  await guest.close();
});
