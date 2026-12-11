import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q4000-${crypto.randomUUID().slice(0, 8)}`;

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test('Zoom uses a 4000 px display copy and says so', async ({ page }) => {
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
    source_width: 4800,
    source_height: 3200,
    critique: patched
  }).select('id').single();
  expect(error, error?.message || 'insert').toBeFalsy();
  const working = await sharp({
    create: { width: 4800, height: 3200, channels: 3, background: { r: 40, g: 70, b: 50 } }
  }).jpeg({ quality: 90 }).toBuffer();
  const saved = await saveDisplayCopy(client, data.id, working);
  expect(saved.width).toBe(4000);

  const token = mintSession({ memberId: MEMBER, email: `${MEMBER}@example.test` });
  await page.addInitScript((a) => {
    window.sessionStorage.setItem('ar_critique_session', a.token);
    window.localStorage.setItem('ar_critique_session_ls', a.token);
    window.sessionStorage.setItem('ar_critique_handoff_attempted', '1');
    window.sessionStorage.setItem('ar_critique_bound', a.memberId);
  }, { token, memberId: MEMBER });
  await page.goto(`/tools/photo-critique/${data.id}?session=${encodeURIComponent(token)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await page.getByRole('button', { name: 'Zoom ⤢' }).first().click();
  const note = page.getByTestId('ar-pz-res-note');
  await expect(note).toContainText('4000 pixels');
  await expect(note).toContainText('4800 × 3200');
  const nat = await page.locator('.ar-pz-lbinner img').evaluate((img) => img.naturalWidth);
  expect(nat).toBe(4000);

  await deleteCritiqueAndStorage(client, data.id);
});
