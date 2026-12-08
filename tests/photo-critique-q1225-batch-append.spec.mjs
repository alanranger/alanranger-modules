/**
 * Q1225 — test-batch Choose files appends; duplicates skipped; Clear all.
 * Throwaway mintSession + local JPEGs. Do not press Upload (no AI spend).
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

const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1225-batch-append';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
fs.mkdirSync(SHOTS, { recursive: true });

const jpeg = fs.readFileSync(path.join(root, 'tests/fixtures/sample.jpg'));
function jpegFile(name) {
  return { name, mimeType: 'image/jpeg', buffer: jpeg };
}

test('batch Choose files appends, skips duplicates, Clear all empties', async ({ page }) => {
  test.skip(!LIVE, 'Run against live after deploy');
  const token = mintSession({
    memberId: 'pw-q1225-admin',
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

  const picker = page.getByTestId('batch-files');
  const table = page.locator('table.ar-admin-table', { hasText: 'Intention (blank' });
  await picker.setInputFiles([jpegFile('q1225-a.jpg'), jpegFile('q1225-b.jpg')]);
  await expect(table.getByRole('row')).toHaveCount(3);
  await table.getByRole('row').nth(1).getByPlaceholder('(blank = suggested)').fill('keep-q1225');
  await page.screenshot({ path: path.join(SHOTS, 'after-first-pick.png'), fullPage: true });

  await picker.setInputFiles([jpegFile('q1225-a.jpg'), jpegFile('q1225-d.jpg')]);
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('row').nth(1).getByPlaceholder('(blank = suggested)')).toHaveValue('keep-q1225');
  await expect(page.getByText('1 already in the list')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload & queue 3 photo(s)' })).toBeEnabled();
  await expect(page.getByText('q1225-d.jpg')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'after-append-dup.png'), fullPage: true });

  await table.getByRole('row').nth(2).getByRole('button', { name: 'Remove' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Upload & queue 2 photo(s)' })).toBeEnabled();
  await page.screenshot({ path: path.join(SHOTS, 'after-remove.png'), fullPage: true });

  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByRole('columnheader', { name: 'Remove' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Upload & queue/ })).toBeDisabled();
  await page.screenshot({ path: path.join(SHOTS, 'after-clear-all.png'), fullPage: true });

  await picker.setInputFiles([jpegFile('q1225-a.jpg'), jpegFile('q1225-b.jpg')]);
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Upload & queue 2 photo(s)' })).toBeEnabled();
  await page.screenshot({ path: path.join(SHOTS, 'after-repick.png'), fullPage: true });
});
