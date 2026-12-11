import path from 'node:path';
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createQ2333Suite, shots } from './photo-critique-2333-handoff-setup.mjs';

const suite = createQ2333Suite();

test.describe.configure({ mode: 'serial' });

let critiqueId;

test.beforeAll(async () => {
  fs.mkdirSync(shots, { recursive: true });
  critiqueId = await suite.seedComplete();
});

test.afterAll(async () => {
  await suite.cleanup();
});

test('fresh context: academy hand-off opens critique and strips token', async ({ page }) => {
  const hops = [];
  await suite.interceptLauncher(page, hops);
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(suite.launcherReturnHops(hops).length).toBe(1);
  await suite.assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots, 'fresh-handoff.png') });
});

test('hash-only session is consumed with no token text', async ({ page }) => {
  const hops = [];
  await suite.interceptLauncher(page, hops, { hashOnly: true });
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(suite.launcherReturnHops(hops).length).toBe(1);
  await suite.assertNoTokenLeak(page);
});

test('expired storage: exactly one hand-off then critique renders', async ({ page }) => {
  const hops = [];
  await suite.interceptLauncher(page, hops);
  await page.addInitScript((expired) => {
    sessionStorage.setItem('ar_critique_session', expired);
    localStorage.setItem('ar_critique_session_ls', expired);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
    sessionStorage.removeItem('ar_critique_bound');
  }, suite.mint(-60));
  await page.goto(`/tools/photo-critique/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(suite.launcherReturnHops(hops).length).toBe(1);
  await suite.assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots, 'expired-one-hop.png') });
});