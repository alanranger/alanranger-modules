import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snippetPath = path.join(root, 'Squarespace Snippets', 'academy-do-next-strip-snippet-v2-sends-bearer-token.html');
const shotDir = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1750-journey-tile-5';

const MAIN = {
  allowance: { plan: 'annual', remaining: 3, left: 3, allowance: 3 },
  last: {
    title: 'Zig-zag pier in haze',
    thumb_url: '',
    parent_critique_id: 'parent',
    parent_issue_status: 'partly'
  }
};
const EMPTY = { allowance: { plan: 'annual', remaining: 3, left: 3, allowance: 3 }, last: null };
const TRIAL = { allowance: { plan: 'trial', remaining: 1, left: 1, allowance: 1 }, last: null };
const NONE = {
  allowance: { plan: 'annual', remaining: 0, left: 0, allowance: 3 },
  last: { title: 'Your last critique', thumb_url: '', parent_critique_id: null, parent_issue_status: null }
};

function pageHtml(testOpts) {
  const raw = fs.readFileSync(snippetPath, 'utf8');
  const style = raw.slice(raw.indexOf('<style'), raw.indexOf('</style>') + 8);
  const script = raw.slice(raw.indexOf('<script>') + 8, raw.lastIndexOf('</script>'));
  const flags = JSON.stringify(testOpts);
  return `<!doctype html><html><head><meta charset="utf-8">${style}</head>
<body style="margin:0;background:#0b0f14">
<script>window.__arDoNextStripTest=${flags};</script>
<div id="ar-do-next-strip" class="is-ready" style="display:block">
  <div class="ar-do-next-strip__inner">
    <div class="ar-do-next-strip__tiles" id="ar-do-next-tiles"></div>
  </div>
</div>
<script>${script}</script>
</body></html>`;
}

async function open(page, testOpts, mountOpts) {
  await page.setContent(pageHtml(testOpts), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arMountCritiqueTileTest === 'function');
  await page.evaluate((opts) => window.__arMountCritiqueTileTest(opts), mountOpts);
}

test.describe('Journey tile 5 Photo critique', () => {
  test('member + switch false: 4 tiles, no tile 5', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, { harness: true, live: false, admin: false }, { showFive: false });
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(0);
    await expect(page.locator('.ar-do-next-tile')).toHaveCount(4);
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'member-1400.png'), fullPage: true });
  });

  test('admin + switch false: tile 5, no href, BETA label, widths', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, { harness: true, live: false, admin: true }, { showFive: true, data: MAIN });
    const tile5 = page.locator('[data-ar-critique-tile]');
    await expect(tile5).toHaveCount(1);
    await expect(tile5.locator('a[href]')).toHaveCount(0);
    await expect(tile5.locator('.ar-pc-beta')).toHaveText(/BETA/);
    const w4 = await page.locator('.ar-do-next-tile--goal-checklist').evaluate((el) => el.getBoundingClientRect().width);
    const w5 = await tile5.evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.round(w5)).toBe(Math.round(w4));
    const w123 = await page.locator('.ar-do-next-tile--resume').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
    expect(w123[0]).toBe(w123[1]);
    expect(w123[1]).toBe(w123[2]);
    const rowH = await page.locator('#ar-do-next-tiles').evaluate((el) => Math.round(el.getBoundingClientRect().height));
    expect(rowH).toBeGreaterThanOrEqual(190);
    expect(rowH).toBeLessThanOrEqual(210);
    const btnBox = await page.locator('[data-ar-critique-tile] .ar-pc-btn.is-primary').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { h: Math.round(r.height), wrap: el.scrollWidth > el.clientWidth + 1 };
    });
    expect(btnBox.wrap).toBe(false);
    expect(btnBox.h).toBeLessThanOrEqual(42);
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'admin-1400.png'), fullPage: true });
  });

  test('admin latch: later init without email keeps tile 5', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, { harness: true, live: false }, { showFive: false });
    const first = await page.evaluate(() => window.__arSimulateAdminInit('mem_not_listed', 'info@alanranger.com'));
    expect(first.showFive).toBe(true);
    await page.evaluate((data) => {
      window.__arMountCritiqueTileTest({ showFive: window.__arShouldShowCritiqueTile(), data });
    }, MAIN);
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(1);
    const lost = await page.evaluate(() => window.__arSimulateAdminInit('mem_not_listed', ''));
    expect(lost.viewerIsAdmin).toBe(true);
    expect(lost.showFive).toBe(true);
    await page.evaluate((data) => {
      window.__arMountCritiqueTileTest({ showFive: window.__arShouldShowCritiqueTile(), data });
    }, MAIN);
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(1);
    await page.evaluate(() => window.__arDoNextStripRefresh());
    await page.waitForTimeout(400);
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(1);
    await page.waitForTimeout(2000);
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(1);
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'admin-60s.png'), fullPage: true });
  });

  test('member: still 4 tiles after refresh and delay', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, { harness: true, live: false }, { showFive: false });
    const sim = await page.evaluate(() => window.__arSimulateAdminInit('mem_member', 'member@example.com'));
    expect(sim.showFive).toBe(false);
    await page.evaluate(() => window.__arDoNextStripRefresh());
    await page.waitForTimeout(400);
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(0);
    await expect(page.locator('.ar-do-next-tile')).toHaveCount(4);
    await page.waitForTimeout(2000);
    await expect(page.locator('[data-ar-critique-tile]')).toHaveCount(0);
    await expect(page.locator('.ar-do-next-tile')).toHaveCount(4);
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'member-1400.png'), fullPage: true });
  });

  test('switch true, member: links go to critique URLs', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: MAIN });
    const hrefs = await page.locator('[data-ar-critique-tile] a').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
    expect(hrefs).toContain('https://alanranger-modules.vercel.app/tools/photo-critique');
    expect(hrefs.length).toBeGreaterThanOrEqual(2);
    await expect(page.locator('[data-ar-critique-tile] .ar-pc-beta')).toHaveCount(0);
  });

  test('four states render with mocked data', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: EMPTY });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Get your first critique');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: TRIAL });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('critique in your trial');
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Annual members get 3 a month');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: NONE });
    await expect(page.locator('[data-ar-critique-tile] .n')).toHaveText('0');
    await expect(page.locator('[data-ar-critique-tile] a')).toHaveCount(1);
    await expect(page.locator('[data-ar-critique-tile] a')).toHaveText('My critiques');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: MAIN });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Re-edit · main issue partly fixed');
    await expect(page.locator('[data-ar-critique-tile] a')).toHaveCount(2);
  });

  test('390px stacked, no horizontal scroll', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, { harness: true, live: false, admin: true }, { showFive: true, data: MAIN });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(overflow).toBe(false);
    const tops = await page.locator('.ar-do-next-tile').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    for (let i = 1; i < tops.length; i += 1) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'admin-390.png'), fullPage: true });
  });
});
