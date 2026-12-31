import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const { CRITIQUE_PAGE_URL } = require('../lib/site-urls.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1845-dashboard-critique';
fs.mkdirSync(SHOTS, { recursive: true });

function pageHtml() {
  const raw = fs.readFileSync(dashPath, 'utf8');
  const fns = raw.slice(
    raw.indexOf('function critiqueToolUrl'),
    raw.indexOf('function formatPhotoCritiqueMonth')
  );
  const style = raw.slice(raw.indexOf('<style'), raw.indexOf('</style>') + 8);
  return `<!doctype html><html class="ar-academy"><head><meta charset="utf-8">${style}</head>
<body style="margin:0;background:#0b0f14;color:#f5f5f5;font-family:Arial,Helvetica,sans-serif;padding:24px">
<div class="ar-tile ar-resource-tile--reference-feedback" style="max-width:420px">
  <div class="ar-tile__title">Reference &amp; Live Feedback</div>
  <div class="ar-ref-live-items">
    <div id="arp-photo-critiques-tile" class="ar-ref-live-item ar-ref-live-item--soon" aria-disabled="true" data-ar-pc-card="ref">
      <div class="ar-ref-live-item__head">
        <span class="ar-ref-live-item__label">Photo Critiques</span>
        <span class="ar-ref-live-item__cta ar-ref-live-item__cta--soon">Coming Soon</span>
      </div>
      <div class="ar-ref-live-item__desc">Upload a photo and get a clear critique with next steps.</div>
    </div>
  </div>
</div>
<div id="arp-photo-critiques-help-tile" class="ar-tile ar-span-3 ar-tile--soon" aria-disabled="true" data-ar-pc-card="help" style="max-width:420px;margin-top:16px">
  <div class="ar-tile__title">Photo Critiques <span class="ar-tile__soon">Coming Soon</span></div>
  <div class="ar-tile__desc">Upload your photos and receive a detailed critique using the See Feel Technique framework.</div>
</div>
<script>
var API_BASE = "https://alanranger-modules.vercel.app";
var AR_SITE = {
  ORIGIN: "https://www.alanranger.com",
  CRITIQUE_PAGE: "/academy/photo-critique-review",
  CRITIQUE_TOOL: "/tools/photo-critique"
};
${fns}
</script>
</body></html>`;
}

test('annual/trial/admin open the cards; lapsed stays Coming Soon', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(pageHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arWirePhotoCritiqueLive === 'function');

  expect(await page.evaluate(() => window.__arPlanCanUseCritique({ plan: 'none' }))).toBe(false);
  expect(await page.evaluate(() => window.__arPlanCanUseCritique({ plan: 'annual' }))).toBe(true);
  expect(await page.evaluate(() => window.__arPlanCanUseCritique({ plan: 'trial' }))).toBe(true);
  expect(await page.evaluate(() => window.__arPlanCanUseCritique({ unlimited: true }))).toBe(true);

  await page.evaluate(() => window.__arWirePhotoCritiqueLive({ plan: 'none' }));
  await expect(page.locator('#arp-photo-critiques-tile')).toContainText('Coming Soon');
  await expect(page.locator('#arp-photo-critiques-tile')).toHaveAttribute('aria-disabled', 'true');
  await page.screenshot({ path: path.join(SHOTS, 'cards-lapsed.png') });

  await page.setContent(pageHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arWirePhotoCritiqueLive === 'function');
  await page.evaluate(() => window.__arWirePhotoCritiqueLive({ plan: 'annual' }));
  const ref = page.locator('#arp-photo-critiques-tile');
  await expect(ref).toHaveAttribute('href', CRITIQUE_PAGE_URL + '?go=1');
  await expect(ref).toContainText('Open Photo Critique');
  await expect(ref).not.toContainText('Coming Soon');
  await expect(page.locator('#arp-photo-critiques-help-tile')).toContainText('Open Photo Critique');
  await expect(page.locator('#arp-photo-critiques-help-tile')).not.toContainText('Coming Soon');
  await page.screenshot({ path: path.join(SHOTS, 'cards-annual.png') });
});
