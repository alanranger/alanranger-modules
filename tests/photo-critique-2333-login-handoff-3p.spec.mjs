import path from 'node:path';
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createQ2333Suite, shots } from './photo-critique-2333-handoff-setup.mjs';

test.use({
  launchOptions: { args: ['--test-third-party-cookie-phaseout'] }
});

const suite = createQ2333Suite();
let critiqueId;

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  critiqueId = await suite.seedComplete();
});

test.afterAll(async () => {
  await suite.cleanup();
});

test('chromium 3p-cookie phaseout still opens critique', async ({ page }) => {
  const hops = [];
  await suite.interceptLauncher(page, hops);
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(suite.launcherReturnHops(hops).length).toBeLessThanOrEqual(2);
  await suite.assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots, '3p-cookies.png') });
});