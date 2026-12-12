import path from 'node:path';
import { test, expect, chromium } from '@playwright/test';
import fs from 'node:fs';
import { createQ2333Suite } from './photo-critique-2333-handoff-setup.mjs';

const suite = createQ2333Suite();
const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0005-handoff-debug'
);
const root = path.resolve('G:/Dropbox/alan ranger photography/Website Code/Academy/alanranger-academy-assesment');

test.describe.configure({ mode: 'serial' });

let critiqueId;

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  critiqueId = await suite.seedComplete();
});

test.afterAll(async () => {
  await suite.cleanup();
});

test('debug=1 success: consume session, panel has no token', async ({ page }) => {
  const tok = suite.mint(7200);
  await page.goto(
    `/tools/photo-critique/${critiqueId}?session=${encodeURIComponent(tok)}&debug=1#ar_s=${encodeURIComponent(tok)}`,
    { waitUntil: 'domcontentloaded', timeout: 90000 }
  );
  await expect(page.getByTestId('ar-handoff-debug')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('mf-login-ended')).toHaveCount(0);
  const debugText = await page.getByTestId('ar-handoff-debug').innerText();
  expect(debugText).not.toMatch(/critique_session\.[A-Za-z0-9]/);
  expect(debugText.toLowerCase()).toMatch(/adopt/);
  const body = await page.locator('body').innerText();
  expect(body).not.toMatch(/critique_session\./);
  await page.screenshot({ path: path.join(shots, 'debug-success.png'), fullPage: true });
});

test('debug=1 forced failure: invalid token, panel has no token', async ({ page }) => {
  await page.goto(
    `/tools/photo-critique/${critiqueId}?session=critique_session.invalid.token&debug=1`,
    { waitUntil: 'domcontentloaded', timeout: 90000 }
  );
  await expect(page.getByTestId('ar-handoff-debug')).toBeVisible({ timeout: 30000 });
  const debugText = await page.getByTestId('ar-handoff-debug').innerText();
  expect(debugText).not.toMatch(/critique_session\.[A-Za-z0-9]/);
  const body = await page.locator('body').innerText();
  expect(body).not.toMatch(/critique_session\./);
  await page.screenshot({ path: path.join(shots, 'debug-forced-fail.png'), fullPage: true });
});

test('iframe without review=1 consumes session', async ({ page, baseURL }) => {
  const tok = suite.mint(7200);
  const inner = `${baseURL}/tools/photo-critique/${critiqueId}?session=${encodeURIComponent(tok)}&debug=1#ar_s=${encodeURIComponent(tok)}`;
  await page.setContent(
    `<!doctype html><iframe src="${inner}" style="width:100%;height:100vh;border:0"></iframe>`
  );
  const frame = page.frameLocator('iframe');
  await expect(frame.getByTestId('ar-handoff-debug')).toBeVisible({ timeout: 60000 });
  await expect(frame.getByTestId('mf-login-ended')).toHaveCount(0);
  const debugText = await frame.getByTestId('ar-handoff-debug').innerText();
  expect(debugText).not.toMatch(/critique_session\.[A-Za-z0-9]/);
  await page.screenshot({ path: path.join(shots, 'debug-iframe-success.png'), fullPage: true });
});

test('persistent profile: academy launcher if Memberstack already in', async () => {
  const dir = path.join(root, 'tests/.pw-q0005-profile');
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    viewport: { width: 1280, height: 720 }
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://www.alanranger.com/academy/photo-critique-review', {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  const version = await page.locator('[data-ar-pc-version]').first().getAttribute('data-ar-pc-version').catch(() => null);
  const body = await page.locator('body').innerText().catch(() => '');
  await page.screenshot({ path: path.join(shots, 'persistent-academy.png'), fullPage: true });
  const loggedOut = /log in|sign in|memberstack/i.test(body) && !version;
  if (!version || loggedOut) {
    test.info().annotations.push({
      type: 'note',
      description: 'Persistent profile has no Memberstack session; live modal hop not run (no Alan password).'
    });
    await ctx.close();
    return;
  }
  expect(version).toBe('1.3.1');
  await ctx.close();
});
