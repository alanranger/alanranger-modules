import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q2333-${crypto.randomUUID().slice(0, 8)}`;
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2333-login-handoff'
);

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function token(ttlSec) {
  return mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` }, ttlSec);
}

async function seedComplete() {
  const client = sb();
  const patched = mockCritique({ intention: 'the quiet of early light', genre: 'Landscape' });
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
  return data.id;
}

async function interceptLauncher(page, hops) {
  await page.route('https://www.alanranger.com/**', async (route) => {
    const reqUrl = route.request().url();
    hops.push(reqUrl);
    const url = new URL(reqUrl);
    if (/photo-critique-review/i.test(url.pathname)) {
      const ret = url.searchParams.get('return');
      expect(ret).toBeTruthy();
      const dest = new URL(ret);
      const tok = token(7200);
      dest.searchParams.set('session', tok);
      dest.hash = `ar_s=${encodeURIComponent(tok)}`;
      await route.fulfill({
        status: 302,
        headers: { Location: dest.toString() },
        body: ''
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<html><body>academy</body></html>'
    });
  });
}

async function assertNoTokenLeak(page) {
  const body = await page.locator('body').innerText();
  expect(body).not.toMatch(/critique_session\./);
  expect(page.url()).not.toMatch(/session=/);
  expect(page.url()).not.toMatch(/critique_session\./);
}

test.describe.configure({ mode: 'serial' });

let critiqueId;

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  critiqueId = await seedComplete();
});

test.afterAll(async () => {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
});

test('fresh context: academy hand-off opens critique and strips token', async ({ page }) => {
  const hops = [];
  await interceptLauncher(page, hops);
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(hops.length).toBe(1);
  await assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots, 'fresh-handoff.png') });
});

test('hash-only session is consumed with no token text', async ({ page }) => {
  const tok = token(7200);
  await page.goto(`/tools/photo-critique/${critiqueId}#ar_s=${encodeURIComponent(tok)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  await assertNoTokenLeak(page);
});

test('expired storage: exactly one hand-off then critique renders', async ({ page }) => {
  const hops = [];
  await interceptLauncher(page, hops);
  await page.addInitScript((expired) => {
    sessionStorage.setItem('ar_critique_session', expired);
    localStorage.setItem('ar_critique_session_ls', expired);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
    sessionStorage.removeItem('ar_critique_bound');
  }, token(-60));
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(hops.length).toBe(1);
  await assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots, 'expired-one-hop.png') });
});

test.describe('webkit', () => {
  test.use({ browserName: 'webkit' });
  test('webkit hand-off opens critique', async ({ page }) => {
    const hops = [];
    await interceptLauncher(page, hops);
    await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
    expect(hops.length).toBe(1);
    await assertNoTokenLeak(page);
    await page.screenshot({ path: path.join(shots, 'webkit.png') });
  });
});

test.describe('third-party cookies blocked', () => {
  test.use({
    launchOptions: { args: ['--test-third-party-cookie-phaseout'] }
  });
  test('chromium 3p-cookie phaseout still opens critique', async ({ page }) => {
    const hops = [];
    await interceptLauncher(page, hops);
    await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
    expect(hops.length).toBe(1);
    await assertNoTokenLeak(page);
    await page.screenshot({ path: path.join(shots, '3p-cookies.png') });
  });
});
