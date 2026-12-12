import path from 'node:path';
import { test, expect, devices } from '@playwright/test';
import fs from 'node:fs';
import {
  MEMBER,
  mint,
  seedComplete,
  interceptLauncher,
  assertNoTokenLeak,
  launcherHops,
  shots0028,
  idsFile,
  vercelBypassHeaders,
  photoFrame,
  drawFromMarker,
  feedbackRow,
  cleanup
} from './photo-critique-0028-setup.mjs';

const bypass = vercelBypassHeaders();
const iphone = devices['iPhone 13'];

test.use({
  browserName: 'webkit',
  extraHTTPHeaders: bypass
});

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  fs.mkdirSync(shots0028, { recursive: true });
  fs.writeFileSync(idsFile, `member\t${MEMBER}\n`);
  expect(bypass['x-vercel-protection-bypass'], 'VERCEL_AUTOMATION_BYPASS_SECRET missing').toBeTruthy();
});

test.afterAll(async () => {
  await cleanup();
});

async function hopOpensCritique(page, tag) {
  const id = await seedComplete(`hop-${tag}`);
  const hops = [];
  await interceptLauncher(page, hops, mint);
  await page.goto(`/tools/photo-critique/${id}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(launcherHops(hops).length).toBeLessThanOrEqual(2);
  await assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots0028, `hop-${tag}.png`), fullPage: true });
  return id;
}

async function expiredOneHop(page, tag) {
  const id = await seedComplete(`expired-${tag}`);
  const hops = [];
  await interceptLauncher(page, hops, mint);
  await page.addInitScript((expired) => {
    sessionStorage.setItem('ar_critique_session', expired);
    localStorage.setItem('ar_critique_session_ls', expired);
    sessionStorage.removeItem('ar_critique_handoff_attempted');
    sessionStorage.removeItem('ar_critique_bound');
  }, mint(-60));
  await page.goto(`/tools/photo-critique/${id}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  expect(launcherHops(hops).length).toBe(1);
  await assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots0028, `expired-${tag}.png`), fullPage: true });
}

async function debugAdopt(page, tag) {
  const id = await seedComplete(`debug-${tag}`);
  const tok = mint(7200);
  await page.goto(
    `/tools/photo-critique/${id}?session=${encodeURIComponent(tok)}&debug=1#ar_s=${encodeURIComponent(tok)}`,
    { waitUntil: 'domcontentloaded', timeout: 90000 }
  );
  await expect(page.getByTestId('ar-handoff-debug')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
  const debugText = await page.getByTestId('ar-handoff-debug').innerText();
  expect(debugText).not.toMatch(/critique_session\.[A-Za-z0-9]/);
  expect(debugText.toLowerCase()).toMatch(/adopt/);
  expect(debugText).toMatch(/"status":200/);
  await assertNoTokenLeak(page);
  await page.screenshot({ path: path.join(shots0028, `debug-${tag}.png`), fullPage: true });
}

test.describe('desktop Safari 1440x900', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
    isMobile: false,
    hasTouch: false
  });

  test('launcher hop opens critique', async ({ page }) => {
    await hopOpensCritique(page, 'desktop');
  });

  test('expired session one hop', async ({ page }) => {
    await expiredOneHop(page, 'desktop');
  });

  test('debug=1 adopt then load 200', async ({ page }) => {
    await debugAdopt(page, 'desktop');
  });
});

test.describe('iPhone 13 WebKit', () => {
  test.use({
    viewport: iphone.viewport,
    userAgent: iphone.userAgent,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: iphone.deviceScaleFactor
  });

  test('launcher hop opens critique', async ({ page }) => {
    await hopOpensCritique(page, 'iphone');
  });

  test('expired session one hop', async ({ page }) => {
    await expiredOneHop(page, 'iphone');
  });

  test('debug=1 adopt then load 200', async ({ page }) => {
    await debugAdopt(page, 'iphone');
  });

  test('draw circle normal + zoom, Send', async ({ page }) => {
    const id = await seedComplete('draw-iphone');
    const tok = mint(7200);
    await page.addInitScript((a) => {
      sessionStorage.setItem('ar_critique_session', a.token);
      localStorage.setItem('ar_critique_session_ls', a.token);
      sessionStorage.setItem('ar_critique_handoff_attempted', '1');
      sessionStorage.setItem('ar_critique_bound', a.memberId);
    }, { token: tok, memberId: MEMBER });
    await page.goto(`/tools/photo-critique/${id}?session=${encodeURIComponent(tok)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });
    await expect(page.getByTestId('mf-panel')).toBeVisible({ timeout: 60000 });
    const col = page.getByTestId('mf-feedback-column');
    await col.getByTestId('mf-circle-mode').scrollIntoViewIfNeeded();
    await col.getByTestId('mf-circle-mode').click();
    await expect(col.getByTestId('mf-circle-mode')).toHaveText(/Drawing – drag on the photo/);
    await drawFromMarker(page);
    await expect(col.getByTestId('mf-circ-A')).toBeVisible({ timeout: 8000 });
    await col.getByTestId('mf-circ-label-A').fill('q0028 iphone tree');
    await page.screenshot({ path: path.join(shots0028, 'draw-normal-iphone.png'), fullPage: true });

    await page.getByRole('button', { name: /Zoom/ }).first().click();
    const aside = page.getByTestId('mf-zoom-aside');
    await expect(aside.getByTestId('mf-circ-A')).toBeVisible();
    await expect(page.locator('.ar-pz-lb.open [data-testid="mf-photo-circ-A"]')).toBeVisible();
    await page.screenshot({ path: path.join(shots0028, 'draw-zoom-iphone.png'), fullPage: true });
    await page.getByTestId('mf-zoom-close').click();

    const put = page.waitForResponse((r) => r.url().includes('/member-feedback') && r.request().method() === 'PUT');
    await col.getByTestId('mf-send').click();
    expect((await put).ok()).toBeTruthy();
    await expect(page.getByTestId('mf-confirm')).toHaveAttribute('data-kind', 'ok');
    await page.screenshot({ path: path.join(shots0028, 'draw-send-iphone.png'), fullPage: true });

    const rows = await feedbackRow(id);
    expect(rows.length).toBe(1);
    expect(rows[0].circles[0].n).toBe('A');
    expect(rows[0].circles[0].label).toBe('q0028 iphone tree');
  });
});
