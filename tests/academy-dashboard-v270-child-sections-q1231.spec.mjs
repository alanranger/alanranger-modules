import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-v268-audit';
fs.mkdirSync(SHOTS, { recursive: true });

const CHILD_HASHES = [
  ['rps/panel-guides', '#ar-rps-titled-grid .ar-fp-mod-btn'],
  ['rps/mentoring', '#ar-rps-titled-grid .ar-fp-mod-btn'],
  ['applied-learning/portraits-headshots', '#ar-applied-titled-grid .ar-fp-mod-btn'],
  ['applied-learning/close-up-food', '#ar-applied-titled-grid .ar-fp-mod-btn']
];

function fixtureHtml(hash) {
  const raw = fs.readFileSync(dashPath, 'utf8');
  const styles = [];
  const re = /<style>[\s\S]*?<\/style>/g;
  let m;
  while ((m = re.exec(raw))) styles.push(m[0]);
  const start = raw.indexOf('<div class="ar-academy-dashboard">');
  const navStart = raw.indexOf('(function initArDashNav()');
  const navEnd = raw.indexOf('</script>', navStart);
  const endMark = raw.indexOf('END: AR | DASHBOARD: RECENT ACTIVITY + BOOKMARKS');
  const commentClose = raw.indexOf('-->', endMark);
  const htmlCut = commentClose > 0 ? commentClose + 3 : (endMark > 0 ? endMark : navStart);
  const html = raw.slice(start, htmlCut).replace(/<script[\s\S]*?<\/script>/gi, '');
  const navJs = raw.slice(navStart, navEnd);
  const hashBoot = hash ? `try { history.replaceState(null, '', '#${hash}'); } catch (e) {}` : '';
  return `<!doctype html><html class="ar-academy"><head><meta charset="utf-8">${styles.join('\n')}</head>
<body style="margin:0;background:#0b0f14;color:#f5f5f5;font-family:Arial,Helvetica,sans-serif">
${html}
<script>
${hashBoot}
${navJs}
</script>
</body></html>`;
}

test.describe('v2.7.0 child sections (fixture)', () => {
  test('cold hash boot shows tiles or loading spinner (never blank)', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    for (const [hash, sel] of CHILD_HASHES) {
      await page.setContent(fixtureHtml(hash), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      await page.waitForTimeout(400);
      const tiles = page.locator(sel);
      const spin = page.locator('.ar-dash-grid-spin');
      const tileCount = await tiles.count();
      const spinVisible = await spin.isVisible().catch(() => false);
      expect(tileCount > 0 || spinVisible).toBeTruthy();
    }
  });

  test('RPS child numbering restarts per group', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(fixtureHtml('rps/panel-guides'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn__cnt').first()).toHaveText('1');
    await page.evaluate(() => window.__arDashNavShow('rps', 'mentoring', { skipHistory: true }));
    await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn__cnt').first()).toHaveText('1');
  });

  test('catalog wipe remounts active child section', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(fixtureHtml('rps/mentoring'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await page.evaluate(() => {
      if (window.__arDashInvalidateTitled) window.__arDashInvalidateTitled();
      if (window.__arDashNavRefresh) window.__arDashNavRefresh();
    });
    await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn, #ar-rps-titled-grid .ar-rps-cube').first()).toBeVisible({ timeout: 10000 });
  });
});