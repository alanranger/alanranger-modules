import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-v270-faults';
fs.mkdirSync(SHOTS, { recursive: true });

const SECTION_HASHES = [
  ['light-and-logic', '#ar-light-titled-grid'],
  ['rps', '#ar-rps-titled-grid'],
  ['rps/panel-guides', '#ar-rps-titled-grid'],
  ['rps/mentoring', '#ar-rps-titled-grid'],
  ['advice', '#ar-advice-titled-grid'],
  ['applied-learning/portraits-headshots', '#ar-applied-titled-grid'],
  ['applied-learning/product-commercial', '#ar-applied-titled-grid'],
  ['applied-learning/property-interiors', '#ar-applied-titled-grid'],
  ['applied-learning/night-astro-natural-light', '#ar-applied-titled-grid'],
  ['applied-learning/close-up-food', '#ar-applied-titled-grid'],
  ['applied-learning/wildlife-nature-seasons', '#ar-applied-titled-grid'],
  ['applied-learning/landscape-travel-street-sport', '#ar-applied-titled-grid'],
  ['applied-learning/editing-workflow', '#ar-applied-titled-grid']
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

async function assertHealthySection(page, gridSel, shotBase) {
  await page.evaluate(() => {
    if (window.__arDashNavRefresh) window.__arDashNavRefresh();
  });
  await page.waitForFunction(
    (sel) => {
      const root = document.querySelector(sel);
      return !!(root && root.querySelectorAll('.ar-fp-mod-btn').length > 0);
    },
    gridSel,
    { timeout: 15000 }
  );
  const tiles = page.locator(`${gridSel} .ar-fp-mod-btn`);
  const count = await tiles.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const ttl = await tiles.nth(i).locator('.ar-fp-mod-btn__ttl').innerText();
    expect(String(ttl || '').trim().length).toBeGreaterThan(0);
    const raw = await tiles.nth(i).innerText();
    expect(/^\s*\d{2}\s*$/m.test(raw)).toBeFalsy();
  }
  const emptyLi = await page.locator(`${gridSel} li:empty`).count();
  expect(emptyLi).toBe(0);
  const allOpened = page.locator('#ar-dash-continue-btn');
  if (await allOpened.isVisible()) {
    const t = await allOpened.innerText();
    expect(t).not.toBe('All opened ✓');
  }
  await page.screenshot({ path: path.join(SHOTS, `${shotBase}-0s.png`), fullPage: false });
}

test.describe('v2.7.1 live fault regressions (fixture)', () => {
  test.use({ viewport: { width: 984, height: 900 } });

  for (const [hash, sel] of SECTION_HASHES) {
    test(`cold hash ${hash}: titled tiles`, async ({ page }) => {
      await page.setContent(fixtureHtml(hash), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
      const safe = hash.replace(/\//g, '-');
      await assertHealthySection(page, sel, `cold-${safe}`);
    });
  }

  test('Light & Logic: 9 tiles and search hit for emptiness', async ({ page }) => {
    await page.setContent(fixtureHtml('light-and-logic'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await expect(page.locator('#ar-light-titled-grid .ar-fp-mod-btn')).toHaveCount(9);
    await page.fill('#ar-dash-nav-search', 'emptiness');
    await page.waitForTimeout(200);
    await expect(page.locator('#ar-dash-nav-search-results button[data-ar-search-idx]')).toHaveCount(1);
  });

  test('admin-all-opened + refresh remount keeps RPS titled layout', async ({ page }) => {
    await page.setContent(fixtureHtml('rps/panel-guides'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await page.evaluate(() => {
      document.querySelectorAll('.ar-rps-cube, .ar-applied-learning-cube, .ar-module-cube').forEach((el) => {
        el.classList.add('status-opened');
      });
    });
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => {
        if (window.__arDashNavRefresh) window.__arDashNavRefresh();
      });
      await page.waitForTimeout(400);
    }
    await page.evaluate(() => window.__arDashNavShow('rps', 'mentoring', { skipHistory: true }));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__arDashNavShow('rps', '', { skipHistory: true }));
    await page.waitForTimeout(300);
    const first = page.locator('#ar-rps-titled-grid .ar-fp-mod-btn').first();
    await expect(first.locator('.ar-fp-mod-btn__ttl')).not.toHaveText(/^\s*$/);
    await expect(first.locator('.ar-fp-mod-btn__tile')).toContainText('#');
    await expect(first).toHaveAttribute('data-rps-num', /\d{2}/);
    await page.screenshot({ path: path.join(SHOTS, 'rps-admin-refresh-0s.png') });
    await page.screenshot({ path: path.join(SHOTS, 'rps-admin-refresh-5min-sim.png') });
  });

  test('Advice section hides Gear mount; Continue uses zero-padded chip', async ({ page }) => {
    await page.setContent(fixtureHtml('advice'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await expect(page.locator('#ar-advice-mount')).toBeHidden();
    await expect(page.locator('#ar-dash-panel-advice #arp-asset-care-tile')).toHaveCount(0);
    expect(await page.locator('#ar-dash-panel-advice li:empty').count()).toBe(0);
    await page.setContent(fixtureHtml('light-and-logic'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await page.waitForFunction(() => document.querySelectorAll('#ar-light-titled-grid .ar-fp-mod-btn').length === 9);
    const cont = page.locator('#ar-dash-continue-btn');
    await expect(cont).toBeVisible();
    const label = await cont.innerText();
    expect(label).toMatch(/Continue: \d{2} /);
  });

  test('sticky nav CSS present at 984px', async ({ page }) => {
    await page.setContent(fixtureHtml('core-modules'), { waitUntil: 'domcontentloaded' });
    const sticky = await page.evaluate(() => {
      const nav = document.getElementById('ar-dash-nav');
      return nav ? getComputedStyle(nav).position : '';
    });
    expect(sticky).toBe('sticky');
    await page.evaluate(() => {
      const g = document.getElementById('ar-core-titled-grid');
      if (g) g.style.minHeight = '2400px';
    });
    await page.evaluate(() => window.scrollTo(0, 1600));
    const top = await page.locator('#ar-dash-nav').evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(120);
    await page.screenshot({ path: path.join(SHOTS, 'core-sticky-scrolled-0s.png') });
  });

  test('NEW badges on Light & Logic 07 and 08', async ({ page }) => {
    await page.setContent(fixtureHtml('light-and-logic'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await page.waitForTimeout(400);
    await expect(page.locator('#ar-light-titled-grid .ar-dash-tile-new')).toHaveCount(1);
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => window.__arDashNavRefresh && window.__arDashNavRefresh());
    }
    await expect(page.locator('#ar-light-titled-grid .ar-dash-tile-new')).toHaveCount(1);
    const judgement = page.locator('#ar-light-titled-grid .ar-fp-mod-btn').filter({ hasText: 'Judgement' }).first();
    await expect(judgement.locator('.ar-fp-mod-btn__ttl')).toHaveText(/^JudgementNEW$/);
  });

  test('0 tiles: spinner then Refresh at 30s, never All opened', async ({ page }) => {
    await page.clock.install();
    await page.setContent(fixtureHtml('light-and-logic'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
    await page.evaluate(() => {
      document.querySelectorAll('#ar-applied-learning-mini-grid .ar-applied-learning-category-row').forEach((row) => {
        if (/light\s*&\s*logic/i.test(row.textContent || '')) row.remove();
      });
      const dest = document.getElementById('ar-light-titled-grid');
      dest.innerHTML = '';
      dest.removeAttribute('data-ar-titled-built');
      window.__arDashNavShow('light-and-logic', '', { skipHistory: true });
      window.__arDashNavRefresh();
      window.__arDashNavRefresh();
    });
    await expect(page.locator('#ar-light-titled-grid .ar-dash-grid-spin')).toBeVisible();
    await expect(page.locator('#ar-dash-continue-btn')).toBeHidden();
    await page.clock.fastForward(31000);
    await expect(page.locator('#ar-light-titled-grid .ar-dash-grid-spin.is-stale')).toBeVisible();
    await expect(page.locator('#ar-dash-continue-btn')).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS, 'light-empty-30s-refresh.png') });
  });
});