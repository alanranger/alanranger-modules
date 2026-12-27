/**
 * Active-step pulse capture (QUESTION 2026-12-27-critique-active-step-pulse).
 */
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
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
const { createInvite, sendOtp, verifyOtp, wipeHarnessDemoData } = require('../lib/photo-critique/demo-invite.js');
const { PATHS } = require('../lib/site-urls.js');

const base = process.env.PLAYWRIGHT_BASE_URL || 'https://alanranger-modules.vercel.app';
const LIVE = /alanranger-modules/.test(base);
const OUT = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-27-active-step-pulse';
const runId = crypto.randomUUID().slice(0, 8);
const email = `pw-pulse-${runId}+demo-pw@example.test`;

test.describe.configure({ mode: 'serial' });
test.setTimeout(180000);
fs.mkdirSync(OUT, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function openWizard(page, session) {
  await page.goto(`${base}${PATHS.CRITIQUE_TOOL}?session=${encodeURIComponent(session)}&demo=1`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Drop a JPG here/i)).toBeVisible({ timeout: 20000 });
}

function toMp4(webm, mp4) {
  let bin = null;
  try { bin = require('ffmpeg-static'); } catch (_e) { bin = null; }
  if (!bin || !fs.existsSync(bin)) throw new Error('ffmpeg-static not found');
  const r = spawnSync(bin, ['-y', '-i', webm, '-an', '-t', '4', '-vf', 'fps=12,scale=trunc(iw/2)*2:trunc(ih/2)*2', mp4], {
    encoding: 'utf8'
  });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || 'ffmpeg failed');
}

test.beforeAll(async () => {
  test.skip(!LIVE, 'Set PLAYWRIGHT_BASE_URL to alanranger-modules');
});

test.afterAll(async () => {
  await wipeHarnessDemoData(sb());
});

test('pulse on live wizard at 1280 and 375 plus reduced-motion still', async ({ browser }) => {
  const client = sb();
  const created = await createInvite(client, {
    name: 'Pulse', email, photos: 1, re_edits_per_photo: 0, access_days: 30
  }, 'pw-live');
  await sendOtp(client, created.invite.token, email);
  const { data: otpRow } = await client.from('critique_demo_invites').select('test_otp').eq('id', created.invite.id).single();
  const verified = await verifyOtp(client, created.invite.token, email, otpRow.test_otp);

  for (const [name, width, height] of [['1280', 1280, 900], ['375', 375, 800]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      recordVideo: { dir: OUT, size: { width, height } }
    });
    const page = await context.newPage();
    await openWizard(page, verified.session);
    const anim = await page.locator('[data-step-mode="current"] section').evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toMatch(/arPulseCard/i);
    await page.waitForTimeout(4200);
    await page.screenshot({ path: path.join(OUT, `wizard-pulse-${name}.png`), fullPage: true });
    await context.close();
    const webm = await page.video()?.path();
    if (webm && fs.existsSync(webm)) {
      toMp4(webm, path.join(OUT, `wizard-pulse-${name}.mp4`));
      try { fs.unlinkSync(webm); } catch (_e) { /* keep mp4 */ }
    }
  }

  const stillCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const still = await stillCtx.newPage();
  await still.emulateMedia({ reducedMotion: 'reduce' });
  await openWizard(still, verified.session);
  const reduced = await still.locator('[data-step-mode="current"] section').evaluate((el) => getComputedStyle(el).animationName);
  expect(reduced === 'none' || reduced === '').toBeTruthy();
  await still.screenshot({ path: path.join(OUT, 'wizard-reduced-motion-1280.png'), fullPage: true });
  await stillCtx.close();
});
