import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = 'mock';
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');

const MEMBER = 'pw-q1510-throwaway';
const PARENT_INTENTION = 'the quiet of early light';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOT = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1510-relogin/resume.png';
const ALAN_ID = 'mem_cmlawp8jq09ka0sqe90ya793t';
const PIER_PROTECTED = [
  '92da1b04-9385-45d5-83b1-c5851bdb888f',
  '1ca06d0a-ba13-48f6-8bc9-3601eb737a16',
  'e2604195-c98d-4699-845f-ec6449890dec',
  'f15f10b9-8d44-44c5-8dff-3da78445fb22',
  '3f40ee17-19bb-4d03-9a16-400e9c34eb3d',
  '3bbfdea2-771b-4862-9035-ddf0a79a468a',
  'c49cbdc5-e300-481d-852f-e784d0428be3',
  'bc5c2ce1-4f8d-41c9-9279-805d134a6177',
  'f1cc0847-46e8-4700-b150-05c5c63c762e',
  'd06022d9-d472-48de-9ea5-281a3de8f7d4'
];

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function token(ttlSec) {
  return mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` }, ttlSec);
}

function authHeaders(tok) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` };
}

async function uploadOnly(request, extra = {}) {
  const tok = token(2 * 60 * 60);
  const headers = authHeaders(tok);
  const upRes = await request.post('/api/photo-critique/upload-urls', {
    headers,
    data: {
      genre: 'Landscape',
      edited: !!extra.parent_critique_id,
      parent_critique_id: extra.parent_critique_id || null,
      upload_filename: 'pier-resume.jpg',
      ...extra
    }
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
  return { id: up.critique_id, token: tok };
}

async function interceptHandoff(page) {
  const urls = [];
  await page.route('https://www.alanranger.com/**', async (route) => {
    urls.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<html><body>handoff</body></html>'
    });
  });
  return urls;
}

function returnFromHandoff(handoffUrl) {
  const u = new URL(handoffUrl);
  expect(u.pathname).toBe('/academy/photo-critique-review');
  const ret = u.searchParams.get('return');
  expect(ret).toBeTruthy();
  return new URL(ret);
}

async function wipeMember() {
  const client = sb();
  const { data: rows } = await client.from('critiques').select('id, member_id').eq('member_id', MEMBER);
  for (const row of rows || []) {
    if (PIER_PROTECTED.includes(row.id) || row.member_id === ALAN_ID) {
      throw new Error(`refusing to wipe protected ${row.id}`);
    }
    await client.from('critique_images').delete().eq('critique_id', row.id);
    await client.from('critiques').delete().eq('id', row.id);
  }
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => { await wipeMember(); });
test.afterAll(async () => { await wipeMember(); });

test('start after expiry resumes the same row with no duplicate', async ({ page, request }) => {
  const { id } = await uploadOnly(request);
  const urls = await interceptHandoff(page);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token(7200))}&resume=${id}`);
  await expect(page.getByRole('button', { name: /Start (re-edit critique|Critique Assessment)/i })).toBeEnabled({ timeout: 20000 });

  await page.evaluate((expired) => {
    sessionStorage.setItem('ar_critique_session', expired);
    localStorage.setItem('ar_critique_session_ls', expired);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
  }, token(-60));

  await page.getByRole('button', { name: /Start (re-edit critique|Critique Assessment)/i }).click();
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  const ret = returnFromHandoff(urls[0]);
  expect(ret.searchParams.get('resume')).toBe(id);

  const fresh = token(7200);
  await page.goto(`${ret.pathname}?${ret.searchParams.toString()}&session=${encodeURIComponent(fresh)}`);
  await expect(page.getByRole('button', { name: /Start (re-edit critique|Critique Assessment)/i })).toBeEnabled();
  await expect(page.getByText(/pier-resume\.jpg|Your photo/i)).toBeVisible();
  fs.mkdirSync(path.dirname(SHOT), { recursive: true });
  await page.screenshot({ path: SHOT, fullPage: true });

  const client = sb();
  const { data: rows } = await client.from('critiques').select('id, status').eq('member_id', MEMBER);
  expect((rows || []).filter((r) => r.status === 'uploading' || r.status === 'failed').map((r) => r.id)).toEqual([id]);
});

test('re-edit resume keeps locked intention and parent', async ({ page, request }) => {
  const parentUp = await uploadOnly(request);
  await sb().from('critiques').update({
    status: 'complete',
    intention: PARENT_INTENTION,
    intention_source: 'own_upload',
    genre: 'Landscape',
    critique: mockCritique({ intention: PARENT_INTENTION, genre: 'Landscape' })
  }).eq('id', parentUp.id);

  const child = await uploadOnly(request, { parent_critique_id: parentUp.id });
  const urls = await interceptHandoff(page);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token(7200))}&parent=${parentUp.id}&resume=${child.id}`);
  await expect(page.getByText(/Re-edit of/i)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(PARENT_INTENTION)).toBeVisible();

  await page.evaluate((expired) => {
    sessionStorage.setItem('ar_critique_session', expired);
    localStorage.setItem('ar_critique_session_ls', expired);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
  }, token(-60));
  await page.getByRole('button', { name: /Start re-edit critique/i }).click();
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  const ret = returnFromHandoff(urls[urls.length - 1]);
  expect(ret.searchParams.get('resume')).toBe(child.id);
  expect(ret.searchParams.get('parent')).toBe(parentUp.id);
});

test('visibilitychange with 5 minutes left starts a resume handoff', async ({ page, request }) => {
  const { id } = await uploadOnly(request);
  const urls = await interceptHandoff(page);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token(7200))}&resume=${id}`);
  await expect(page.getByRole('button', { name: /Start (re-edit critique|Critique Assessment)/i })).toBeEnabled({ timeout: 20000 });
  await page.evaluate((soon) => {
    sessionStorage.setItem('ar_critique_session', soon);
    localStorage.setItem('ar_critique_session_ls', soon);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
  }, token(5 * 60));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  const ret = returnFromHandoff(urls[0]);
  expect(ret.searchParams.get('resume')).toBe(id);
});

test('failed handoff twice shows Log in again once with no loop', async ({ page }) => {
  const urls = await interceptHandoff(page);
  await page.goto('/tools/photo-critique');
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  const ret = returnFromHandoff(urls[0]);
  expect(ret.searchParams.get('handoff')).toBeNull();
  await page.goto(`${ret.pathname}`);
  await expect(page.getByRole('link', { name: /Log in again/i })).toBeVisible({ timeout: 20000 });
  const hops = urls.length;
  await page.getByRole('link', { name: /Log in again/i }).click();
  await expect.poll(() => urls.length).toBeGreaterThan(hops);
  const ret2 = returnFromHandoff(urls[urls.length - 1]);
  expect(ret2.searchParams.get('handoff')).toBe('1');
  await page.goto(`${ret2.pathname}?handoff=1`);
  await expect(page.getByTestId('mf-login-ended')).toHaveAttribute('data-stuck', '1');
  await expect(page.getByRole('link', { name: /Log in again/i })).toHaveCount(0);
  expect(urls.length).toBeLessThan(6);
});

test('result page feedback after expiry returns to the same critique', async ({ page, request }) => {
  const tok = token(7200);
  const { id } = await uploadOnly(request);
  await sb().from('critiques').update({
    status: 'complete',
    intention: PARENT_INTENTION,
    critique: mockCritique({ intention: PARENT_INTENTION, genre: 'Landscape' })
  }).eq('id', id);

  const urls = await interceptHandoff(page);
  await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(tok)}`);
  await expect(page.getByText(/Was this critique right/i)).toBeVisible({ timeout: 20000 });
  await page.evaluate((expired) => {
    sessionStorage.setItem('ar_critique_session', expired);
    localStorage.setItem('ar_critique_session_ls', expired);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
  }, token(-60));
  await page.getByTestId('mf-send').click();
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  const ret = returnFromHandoff(urls[urls.length - 1]);
  expect(ret.pathname).toBe(`/tools/photo-critique/${id}`);
});
