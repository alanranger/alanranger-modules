import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-v273-nav';
fs.mkdirSync(SHOTS, { recursive: true });

function fixtureHtml() {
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
  const htmlCut = commentClose > 0 ? commentClose + 3 : navStart;
  const html = raw.slice(start, htmlCut).replace(/<script[\s\S]*?<\/script>/gi, '');
  const navJs = raw.slice(navStart, navEnd);
  return `<!doctype html><html class="ar-academy ar-dashboard-pin-stack"><head><meta charset="utf-8">${styles.join('\n')}</head>
<body style="margin:0;background:#0b0f14;color:#f5f5f5">
<div id="ar-academy-header-container" style="position:fixed;top:0;left:0;right:0;height:240px;background:#000;z-index:998">
  <div id="ar-academy-header-welcome"><div id="ar-do-next-banner-stage"><div class="ar-do-next-banner-stage__circle"></div></div>
  <div id="ar-academy-header-welcome-copy"><span id="ar-academy-header-welcome-text">Welcome back, Ruby Ranger</span></div></div>
  <div id="ar-academy-header-center"><h1 id="ar-academy-header-title">Your Personal Academy Dashboard</h1>
  <p id="ar-academy-header-subtitle">Hub</p></div>
  <div id="ar-academy-header-right"><img id="ar-academy-header-brand-logo" alt=""><span id="ar-academy-header-snippet-version">H 2.0.0</span>
  <button type="button" id="ar-academy-header-logout-btn">Log out</button></div>
</div>
<div style="height:240px"></div>
${html}
<script>
try { history.replaceState(null, '', '#light-and-logic'); } catch (e) {}
${navJs}
</script>
</body></html>`;
}

test.describe('v2.7.3 nav + phone header', () => {
  test('NEW pill nowrap at 984/1200/1440', async ({ page }) => {
    for (const w of [984, 1200, 1440]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      const pill = page.locator('.ar-dash-nav__new').first();
      await expect(pill).toBeVisible();
      const wrap = await pill.evaluate((el) => getComputedStyle(el).whiteSpace);
      expect(wrap).toBe('nowrap');
      const label = page.locator('.ar-dash-nav__btn[data-ar-dash-id="light-and-logic"] .ar-dash-nav__label');
      const labelWs = await label.evaluate((el) => getComputedStyle(el).whiteSpace);
      expect(labelWs).not.toBe('nowrap');
      await page.screenshot({ path: path.join(SHOTS, `new-pill-${w}.png`) });
    }
  });

  test('sticky top clears a 240px fixed academy header', async ({ page }) => {
    for (const w of [984, 1200, 1440, 2560]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      await page.evaluate(() => window.__arDashNavShow('core-modules', '', { skipHistory: true }));
      const top = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ar-dash-nav-sticky-top').trim());
      expect(parseInt(top, 10)).toBeGreaterThanOrEqual(250);
      await page.screenshot({ path: path.join(SHOTS, `sticky-${w}-top.png`) });
    }
  });

  test('phone header is 52px in flow at 360/390/414', async ({ page }) => {
    for (const w of [360, 390, 414]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      const box = await page.locator('#ar-academy-header-container').evaluate((el) => {
        const s = getComputedStyle(el);
        return { pos: s.position, h: Math.round(el.getBoundingClientRect().height) };
      });
      expect(box.pos).toBe('relative');
      expect(box.h).toBeLessThanOrEqual(58);
      await expect(page.locator('#ar-academy-header-subtitle')).toBeHidden();
      await page.screenshot({ path: path.join(SHOTS, `phone-header-${w}.png`) });
    }
  });

  test('desktop 1440 header stays tall and not 52px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
    const box = await page.locator('#ar-academy-header-container').evaluate((el) => {
      const s = getComputedStyle(el);
      return { pos: s.position, h: Math.round(el.getBoundingClientRect().height) };
    });
    expect(box.pos).toBe('fixed');
    expect(box.h).toBeGreaterThan(100);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-header-1440.png') });
  });
});
