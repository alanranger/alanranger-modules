import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const { eventPathFromPayload } = require('../api/academy/track-tile-open.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-v274';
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
  <div id="ar-academy-header-welcome"><div id="ar-do-next-banner-stage">
    <div class="ar-do-next-banner-stage__circle" style="background:#2f7d32;border-radius:50%"></div>
    <div class="ar-do-next-banner-stage__label">Foundation</div>
    <div class="ar-do-next-banner-stage__caption">Level 1 of 4</div>
    <div class="ar-do-next-banner-stage__stars">★</div>
  </div>
  <div id="ar-academy-header-welcome-copy"><span id="ar-academy-header-welcome-text">Welcome back, Ruby Ranger</span></div></div>
  <div id="ar-academy-header-center"><h1 id="ar-academy-header-title">Your Personal Academy Dashboard</h1>
  <p id="ar-academy-header-subtitle">Hub</p></div>
  <div id="ar-academy-header-right"><img id="ar-academy-header-brand-logo" alt=""><span id="ar-academy-header-snippet-version">H 2.0.0</span>
  <button type="button" id="ar-academy-header-logout-btn">Log out</button></div>
</div>
<section class="Main-content" style="padding-top:60px">
<div class="sqs-block" style="padding-top:17px">
<div id="ar-do-next-strip" class="is-ready" style="background:#161a20;padding:10px 12px">Your Journey - Coached</div>
</div>
${html}
</section>
<script>
try { history.replaceState(null, '', '#light-and-logic'); } catch (e) {}
${navJs}
</script>
</body></html>`;
}

test.describe('v2.7.4 phone header + nav wrap + event path', () => {
  test('eventPathFromPayload uses href pathname', () => {
    expect(eventPathFromPayload({
      key: 'light-logic-history-of-photography',
      url: 'https://www.alanranger.com/blog-on-photography/the-history-of-photography'
    })).toBe('/blog-on-photography/the-history-of-photography');
    expect(eventPathFromPayload({
      key: 'light-logic-judgement',
      url: '/blog-on-photography/honest-photography-judgement'
    })).toBe('/blog-on-photography/honest-photography-judgement');
  });

  test('nav labels wrap with no ellipsis at 984/1200/1440', async ({ page }) => {
    for (const w of [984, 1200, 1440]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      const label = page.locator('.ar-dash-nav__btn[data-ar-dash-id="light-and-logic"] .ar-dash-nav__label');
      const css = await label.evaluate((el) => {
        const s = getComputedStyle(el);
        return { ws: s.whiteSpace, overflow: s.overflow, ellipsis: s.textOverflow };
      });
      expect(css.ws).not.toBe('nowrap');
      expect(css.ellipsis).not.toBe('ellipsis');
      const pill = page.locator('.ar-dash-nav__new').first();
      await expect(pill).toBeVisible();
      const pillWs = await pill.evaluate((el) => getComputedStyle(el).whiteSpace);
      expect(pillWs).toBe('nowrap');
      await page.screenshot({ path: path.join(SHOTS, `nav-wrap-${w}.png`) });
    }
  });

  test('phone avatar is whole 30px circle and Journey is 12px below header', async ({ page }) => {
    for (const w of [360, 390, 414]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      const geom = await page.evaluate(() => {
        const header = document.getElementById('ar-academy-header-container');
        const circle = document.querySelector('#ar-do-next-banner-stage .ar-do-next-banner-stage__circle');
        const label = document.querySelector('#ar-do-next-banner-stage .ar-do-next-banner-stage__label');
        const strip = document.getElementById('ar-do-next-strip');
        const hr = header.getBoundingClientRect();
        const cr = circle.getBoundingClientRect();
        const sr = strip.getBoundingClientRect();
        return {
          pos: getComputedStyle(header).position,
          headerH: Math.round(hr.height),
          circleH: Math.round(cr.height),
          circleW: Math.round(cr.width),
          clippedTop: cr.top < hr.top - 1,
          clippedBottom: cr.bottom > hr.bottom + 1,
          labelHidden: !label || getComputedStyle(label).display === 'none',
          gap: Math.round(sr.top - hr.bottom)
        };
      });
      expect(geom.pos).toBe('relative');
      expect(geom.headerH).toBeLessThanOrEqual(58);
      expect(geom.circleH).toBe(30);
      expect(geom.circleW).toBe(30);
      expect(geom.clippedTop).toBe(false);
      expect(geom.clippedBottom).toBe(false);
      expect(geom.labelHidden).toBe(true);
      expect(geom.gap).toBeGreaterThanOrEqual(10);
      expect(geom.gap).toBeLessThanOrEqual(16);
      await page.screenshot({ path: path.join(SHOTS, `phone-avatar-${w}.png`) });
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
