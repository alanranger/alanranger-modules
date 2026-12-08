/**
 * Q1610 — throwaway 1-photo pw- batch: spend log cost_usd sums to critique cost.
 * Live Vercel only. Admin session. Local JPEG. No member credits.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}
const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');

const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');
const jpeg = fs.readFileSync(path.join(root, 'tests/fixtures/sample.jpg'));

test('1-photo pw- batch logs spend equal to critique cost', async ({ page }) => {
  test.skip(!LIVE, 'Run against live after deploy');
  test.setTimeout(600000);
  const token = mintSession({
    memberId: 'pw-q1610-admin',
    email: 'info@alanranger.com',
    isAdmin: true
  });
  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
  }, token);
  await page.goto(`/academy/admin/critiques?session=${encodeURIComponent(token)}`);
  await expect(page.getByRole('heading', { name: 'Critique review' })).toBeVisible({ timeout: 30000 });

  const label = `pw-q1610 ${Date.now()}`;
  await page.getByPlaceholder('Batch name e.g. Round 1').fill(label);
  await page.getByTestId('batch-files').setInputFiles({
    name: 'q1610.jpg', mimeType: 'image/jpeg', buffer: jpeg
  });
  await page.getByRole('button', { name: /Upload & queue 1 photo/ }).click();
  await expect(page.getByText(/Queued 1 photo/)).toBeVisible({ timeout: 300000 });

  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: rows } = await sb.from('critiques')
    .select('id, cost_pence, attempt_log, status')
    .eq('batch_label', label);
  expect(rows?.length).toBe(1);
  const critique = rows[0];
  expect(Number(critique.cost_pence)).toBeGreaterThan(0);
  const { data: logs } = await sb.from('api_spend_log')
    .select('cost_usd, cost_gbp, call_kind, is_test')
    .eq('critique_id', critique.id);
  expect((logs || []).length).toBeGreaterThan(0);
  expect((logs || []).every((r) => r.is_test)).toBe(true);
  const sumGbp = (logs || []).reduce((n, r) => n + Number(r.cost_gbp || 0), 0);
  expect(Math.abs(sumGbp - Number(critique.cost_pence) / 100)).toBeLessThan(0.02);
});
