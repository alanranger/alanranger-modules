import path from 'node:path';
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createQ2333Suite, shots } from './photo-critique-2333-handoff-setup.mjs';

test.use({
  browserName: 'webkit',
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'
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

test('webkit hand-off opens critique', async ({ page }) => {
  const hops = [];
  await suite.interceptLauncher(page, hops);
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(suite.launcherReturnHops(hops).length).toBeLessThanOrEqual(2);
  await suite.assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots, 'webkit.png') });
});