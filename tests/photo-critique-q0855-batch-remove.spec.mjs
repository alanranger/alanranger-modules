/**
 * Q0855 — Remove on each test-batch upload row.
 * Throwaway mintSession only. Do not press Upload (no AI spend).
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');

const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/0855-batch-remove';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

const jpeg = fs.readFileSync(path.join(root, 'tests/fixtures/sample.jpg'));
const files = ['q0855-a.jpg', 'q0855-b.jpg', 'q0855-c.jpg'].map((name) => ({
  name, mimeType: 'image/jpeg', buffer: jpeg
}));

test('batch upload Remove drops one row and keeps other values', async ({ page }) => {
  test.skip(!LIVE, 'Run against live after deploy');
  const token = mintSession({
    memberId: 'pw-q0855-admin',
    email: 'info@alanranger.com',
    isAdmin: true
  });
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  await page.goto(`/academy/admin/critiques?session=${encodeURIComponent(token)}`);
  await expect(page.getByRole('heading', { name: 'Critique review' })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('Upload test batch (half-price batch mode)')).toBeVisible();

  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles(files);
  const table = page.locator('table.ar-admin-table', { hasText: 'Intention (blank' });
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('columnheader', { name: 'Remove' })).toBeVisible();
  await table.getByRole('row').nth(3).getByPlaceholder('(blank = suggested)').fill('keep-this-q0855');
  await page.screenshot({ path: path.join(SHOTS, 'three-rows.png'), fullPage: true });

  await table.getByRole('row').nth(2).getByRole('button', { name: 'Remove' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByRole('row').nth(2).getByPlaceholder('(blank = suggested)')).toHaveValue('keep-this-q0855');
  await expect(page.getByRole('button', { name: 'Upload & queue 2 photo(s)' })).toBeEnabled();
  await expect(page.getByText('q0855-b.jpg')).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'after-remove-row-2.png'), fullPage: true });

  await table.getByRole('button', { name: 'Remove' }).nth(1).click();
  await table.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('columnheader', { name: 'Remove' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Upload & queue/ })).toBeDisabled();
  expect(await fileInput.evaluate((el) => el.files.length)).toBe(0);
  await page.screenshot({ path: path.join(SHOTS, 'all-removed.png'), fullPage: true });
});
