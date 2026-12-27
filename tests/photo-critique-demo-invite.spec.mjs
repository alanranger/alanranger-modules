import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { createInvite, wipeHarnessDemoData } = require('../lib/photo-critique/demo-invite.js');

const OUT = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-23-critique-demo';
fs.mkdirSync(OUT, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

test.afterAll(async () => {
  await wipeHarnessDemoData(sb());
});

test('demo OTP sign-in reaches demo home', async ({ page }) => {
  const mockup = path.join(
    'C:/Users/alan/Google Drive/Claude shared resources/Claude Questions for Cursor',
    'MOCKUP-2026-12-23-critique-demo-invite.html'
  );
  fs.copyFileSync(mockup, path.join(OUT, 'MOCKUP-2026-12-23-critique-demo-invite.html'));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('file://' + mockup.replace(/\\/g, '/'));
  await page.screenshot({ path: path.join(OUT, 'mockup-375.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(OUT, 'mockup-1280.png'), fullPage: true });

  const client = sb();
  const email = `demo-pw-ui-${Date.now()}@critique-demo.test`;
  const made = await createInvite(client, { name: 'Mike Betts', email }, 'pw');

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/tools/photo-critique/demo?invite=${made.invite.token}`);
  await expect(page.getByRole('heading', { name: 'Welcome, Mike' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.getByRole('button', { name: /Email me a code/i }).click();
  await expect(page.getByLabel('Digit 1')).toBeVisible();
  await page.screenshot({ path: path.join(OUT, 'screen2-signin-375.png'), fullPage: true });
  let otp = null;
  for (let i = 0; i < 10; i += 1) {
    const { data } = await client.from('critique_demo_invites').select('test_otp').eq('id', made.invite.id).single();
    if (data?.test_otp) { otp = data.test_otp; break; }
    await page.waitForTimeout(300);
  }
  expect(otp).toBeTruthy();
  await page.getByLabel('Digit 1').fill(otp);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/photos left/i)).toBeVisible({ timeout: 25000 });
  await page.screenshot({ path: path.join(OUT, 'screen3-home-375.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(OUT, 'screen3-home-1280.png'), fullPage: true });

  const adminTok = mintSession({ memberId: 'pw-demo-admin', email: 'info@alanranger.com', isAdmin: true });
  await page.addInitScript((tok) => {
    try {
      window.sessionStorage.setItem('ar_admin_session', tok);
      window.localStorage.setItem('ar_admin_session_ls', tok);
      window.sessionStorage.setItem('ar_admin_handoff_attempted', '1');
    } catch (_e) { /* ignore */ }
  }, adminTok);
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto(`/academy/admin/critique-demo?session=${encodeURIComponent(adminTok)}`);
  await page.screenshot({ path: path.join(OUT, 'admin-375.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(OUT, 'admin-1280.png'), fullPage: true });
});
