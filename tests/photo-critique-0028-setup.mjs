import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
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

const fixture = path.join(root, 'tests/fixtures/sample.jpg');
export const shots0028 = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0028-safari-handoff'
);
export const idsFile = path.join(shots0028, 'critique-ids.txt');
export const MEMBER = `pw-q0028-${crypto.randomUUID().slice(0, 8)}`;

export function vercelBypassHeaders() {
  const s = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
  if (!s) return {};
  return {
    'x-vercel-protection-bypass': s,
    'x-vercel-set-bypass-cookie': 'true'
  };
}

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function mint(ttlSec) {
  return mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` }, ttlSec);
}

function withWheres(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.step4.where = { x: 80, y: 40 };
  out.step2.points[3].where = { x: 85, y: 50 };
  out.technique_lines[2].where = { x: 78, y: 55 };
  return out;
}

export async function seedComplete(tag) {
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
  fs.appendFileSync(idsFile, `${data.id}\t${tag}\t${MEMBER}\n`);
  return data.id;
}

export async function interceptLauncher(page, hops, mintFn) {
  await page.route('https://www.alanranger.com/**', async (route) => {
    const reqUrl = route.request().url();
    hops.push(reqUrl);
    const url = new URL(reqUrl);
    if (/photo-critique-review/i.test(url.pathname)) {
      const ret = url.searchParams.get('return');
      expect(ret).toBeTruthy();
      const dest = new URL(ret);
      const tok = mintFn(7200);
      dest.searchParams.delete('session');
      dest.searchParams.set('session', tok);
      dest.hash = `ar_s=${encodeURIComponent(tok)}`;
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<html><body><script>window.location.replace(${JSON.stringify(dest.toString())})</script></body></html>`
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>academy</body></html>' });
  });
}

export async function assertNoTokenLeak(page) {
  await page.waitForFunction(
    () => !String(location.href).includes('critique_session.') && !String(location.hash).includes('ar_s='),
    null,
    { timeout: 15000 }
  );
  const body = await page.locator('body').innerText();
  expect(body).not.toMatch(/critique_session\./);
  expect(page.url()).not.toMatch(/critique_session\./);
}

export function launcherHops(hops) {
  return hops.filter((h) => {
    try {
      return /photo-critique-review/i.test(new URL(h).pathname) && new URL(h).searchParams.has('return');
    } catch (_e) {
      return false;
    }
  });
}

export function photoFrame(page) {
  return page.locator('.ar-mf-wrap > .ar-mf-frame').first();
}

export async function drawFromMarker(page) {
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

export async function cleanup() {
  return cleanupPwMember(sb(), MEMBER);
}

export async function feedbackRow(critiqueId) {
  const client = sb();
  const { data } = await client.from('critique_member_feedback').select('*').eq('critique_id', critiqueId);
  return data || [];
}
