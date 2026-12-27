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
const { createInvite, wipeHarnessDemoData } = require('../lib/photo-critique/demo-invite.js');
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

async function signIn(page, token) {
  await page.goto(`${base}${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Email')).toHaveValue(email, { timeout: 30000 });
  await page.getByRole('button', { name: /Email me a code/i }).click();
  await expect(page.getByLabel('Digit 1')).toBeVisible({ timeout: 20000 });
  let otp = null;
  for (let i = 0; i < 20; i += 1) {
    const { data } = await sb().from('critique_demo_invites').select('test_otp').eq('email', email).maybeSingle();
    if (data?.test_otp) { otp = data.test_otp; break; }
    await page.waitForTimeout(250);
  }
  expect(otp).toBeTruthy();
  await page.getByLabel('Digit 1').fill(otp);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 30000 });
}

function ffmpegBin() {
  const r = spawnSync('npx', ['--yes', 'ffmpeg-static'], { encoding: 'utf8', shell: true });
  const bin = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (bin && fs.existsSync(bin)) return bin;
  throw new Error(r.stderr || 'ffmpeg-static not found');
}

function toMp4(webm, mp4) {
  const r = spawnSync(ffmpegBin(), ['-y', '-i', webm, '-an', '-t', '4', '-vf', 'fps=12,scale=trunc(iw/2)*2:trunc(ih/2)*2', mp4], {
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
  const created = await createInvite(sb(), {
    name: 'Pulse', email, photos: 1, re_edits_per_photo: 0, access_days: 30
  }, 'pw-live');
  const token = created.invite.token;

  for (const [name, width, height] of [['1280', 1280, 900], ['375', 375, 800]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      recordVideo: { dir: OUT, size: { width, height } }
    });
    const page = await context.newPage();
    await signIn(page, token);
    await expect(page.getByText(/Drop a JPG here/i)).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(4200);
    await page.screenshot({ path: path.join(OUT, `wizard-pulse-${name}.png`), fullPage: true });
    await context.close();
    const webm = await page.video()?.path();
    if (webm && fs.existsSync(webm)) {
      toMp4(webm, path.join(OUT, `wizard-pulse-${name}.mp4`));
    }
  }

  const stillCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const still = await stillCtx.newPage();
  await still.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(still, token);
  await expect(still.getByText(/Drop a JPG here/i)).toBeVisible({ timeout: 20000 });
  await still.screenshot({ path: path.join(OUT, 'wizard-reduced-motion-1280.png'), fullPage: true });
  await stillCtx.close();
});
