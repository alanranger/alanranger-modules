import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const { CRITIQUE_PAGE_URL } = require('../lib/site-urls.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snippetPath = path.join(root, 'Squarespace Snippets', 'academy-do-next-strip-snippet-v2-sends-bearer-token.html');
const shotDir = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1802-journey-tile-5';

const MAIN = {
  allowance: { plan: 'annual', remaining: 3, left: 3, allowance: 3, can_buy_packs: true },
  last: {
    title: 'Zig-zag pier in haze',
    thumb_url: '',
    parent_critique_id: 'parent',
    parent_issue_status: 'partly'
  }
};
const EMPTY = { allowance: { plan: 'annual', remaining: 3, left: 3, allowance: 3, can_buy_packs: true }, last: null };
const TRIAL = { allowance: { plan: 'trial', remaining: 1, left: 1, monthly_left: 1, purchased_left: 0, allowance: 1, annual_allowance: 2, can_buy_packs: true }, last: null };
const TRIAL_PACKS = {
  allowance: {
    plan: 'trial', remaining: 1, left: 6, monthly_left: 1, purchased_left: 5,
    allowance: 1, annual_allowance: 2, pack_expires_label: '9 Dec 2027', can_buy_packs: true
  },
  last: null
};
const ANNUAL_PACKS = {
  allowance: {
    plan: 'annual', remaining: 2, left: 7, monthly_left: 2, purchased_left: 5,
    allowance: 2, annual_allowance: 2, can_buy_packs: true
  },
  last: null
};
const NONE_PACKS = {
  allowance: {
    plan: 'none', remaining: 0, left: 5, monthly_left: 0, purchased_left: 5,
    allowance: 0, pack_expires_label: '9 Dec 2027', can_buy_packs: true
  },
  last: null
};
const TRIAL_ZERO = {
  allowance: {
    plan: 'trial', remaining: 0, left: 0, monthly_left: 0, purchased_left: 0,
    allowance: 1, annual_allowance: 2, can_buy_packs: true
  },
  last: null
};
const NONE = {
  allowance: { plan: 'annual', remaining: 0, left: 0, allowance: 3, can_buy_packs: true },
  last: { title: 'Your last critique', thumb_url: '', parent_critique_id: null, parent_issue_status: null }
};
const BONUS = {
  allowance: { plan: 'annual', remaining: 2, left: 8, allowance: 2, bonus_left: 6, can_buy_packs: true },
  last: null
};
const LAPSED = {
  allowance: { plan: 'none', remaining: 0, left: 0, allowance: 0, can_buy_packs: true },
  last: null
};
const UNLIMITED = {
  allowance: {
    plan: 'unlimited',
    unlimited: true,
    remaining: null,
    left: null,
    allowance: null,
    annual_allowance: null,
    can_buy_packs: true
  },
  last: { title: 'Admin shot', thumb_url: '', parent_critique_id: null, parent_issue_status: null }
};
const BONUS_MAIN = {
  allowance: { plan: 'annual', remaining: 2, left: 8, allowance: 2, bonus_left: 6, can_buy_packs: true },
  last: { title: 'Last photo', thumb_url: '', parent_critique_id: null, parent_issue_status: null }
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
    <div class="ar-do-next-strip__card">
      <div class="ar-do-next-strip__tiles" id="ar-do-next-tiles"></div>
    </div>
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

async function tileLayout(page) {
  return page.evaluate(() => {
    const tile = document.querySelector('[data-ar-critique-tile]');
    const heading = tile && tile.querySelector('.ar-do-next-tile__eyebrow');
    const beta = tile && tile.querySelector('.ar-pc-beta');
    const btns = tile ? Array.from(tile.querySelectorAll('.ar-pc-btn')) : [];
    const row = document.getElementById('ar-do-next-tiles');
    const inner = document.querySelector('.ar-do-next-strip__inner');
    const card = document.querySelector('.ar-do-next-strip__card');
    const t = tile ? tile.getBoundingClientRect() : null;
    const inside = (el) => {
      if (!el || !t) return false;
      const r = el.getBoundingClientRect();
      return r.top >= t.top - 1 && r.bottom <= t.bottom + 1 && r.left >= t.left - 1 && r.right <= t.right + 1;
    };
    return {
      innerW: inner ? Math.round(inner.getBoundingClientRect().width) : 0,
      cardW: card ? Math.round(card.getBoundingClientRect().width) : 0,
      rowH: row ? Math.round(row.getBoundingClientRect().height) : 0,
      tileW: t ? Math.round(t.width) : 0,
      tileH: t ? Math.round(t.height) : 0,
      headingOneLine: heading
        ? heading.getBoundingClientRect().height <= parseFloat(getComputedStyle(heading).fontSize) * 1.8 + 2
        : false,
      headingWrap: heading ? heading.scrollWidth > heading.clientWidth + 1 : true,
      btnCount: btns.length,
      btnsInside: btns.every(inside),
      btnWrap: btns.some((el) => el.scrollWidth > el.clientWidth + 1),
      betaUnder: !!(beta && btns[0] && beta.getBoundingClientRect().top >= btns[0].getBoundingClientRect().bottom - 1),
      overflowHidden: tile ? getComputedStyle(tile).overflow === 'hidden' : true
    };
  });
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

  for (const width of [1920, 1440]) {
    test(`admin layout at ${width}px window: heading one line, buttons inside, BETA under`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, { harness: true, live: false, admin: true }, { showFive: true, data: MAIN });
      const tile5 = page.locator('[data-ar-critique-tile]');
      await expect(tile5).toHaveCount(1);
      await expect(tile5.locator('a[href]')).toHaveCount(0);
      await expect(tile5.locator('.ar-pc-beta')).toHaveText(/BETA/);
      await expect(tile5.locator('.ar-pc-btn')).toHaveCount(2);
      const lay = await tileLayout(page);
      expect(lay.headingWrap).toBe(false);
      expect(lay.headingOneLine).toBe(true);
      expect(lay.btnCount).toBe(2);
      expect(lay.btnsInside).toBe(true);
      expect(lay.btnWrap).toBe(false);
      expect(lay.betaUnder).toBe(true);
      expect(lay.overflowHidden).toBe(false);
      expect(lay.rowH).toBeGreaterThanOrEqual(196);
      expect(lay.rowH).toBeLessThanOrEqual(240);
      fs.mkdirSync(shotDir, { recursive: true });
      await page.screenshot({ path: path.join(shotDir, `admin-${width}.png`), fullPage: true });
      fs.writeFileSync(path.join(shotDir, `layout-${width}.json`), JSON.stringify(lay, null, 2));
    });
  }

  test('admin latch: later init without email keeps tile 5', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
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
  });

  test('member: still 4 tiles after refresh and delay', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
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
  });

  test('live true: spendable left on empty annual tile', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { harness: true, live: true, admin: false }, {
      showFive: true,
      data: {
        allowance: { plan: 'annual', remaining: 2, left: 8, allowance: 3, can_buy_packs: true },
        last: null
      }
    });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('8');
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('credits left');
  });

  test('switch true, member: links go to critique URLs', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: MAIN });
    const hrefs = await page.locator('[data-ar-critique-tile] a').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
    expect(hrefs).toContain(CRITIQUE_PAGE_URL);
    expect(hrefs.length).toBeGreaterThanOrEqual(2);
    await expect(page.locator('[data-ar-critique-tile] .ar-pc-beta')).toHaveCount(0);
  });

  test('four states render with mocked data', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: EMPTY });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Get your first critique');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: TRIAL });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('left');
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('1 free trial critique');
    await expect(page.locator('[data-ar-critique-tile]')).not.toContainText('Annual members get');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: NONE });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('0 of 3 left');
    await expect(page.locator('[data-ar-critique-tile] a')).toHaveCount(2);
    await expect(page.locator('[data-ar-critique-tile] a').first()).toHaveText('Past critiques');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: MAIN });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Re-edit · main issue partly fixed');
    await expect(page.locator('[data-ar-critique-tile] a')).toHaveCount(2);
  });

  test('390px stacked, no horizontal scroll, nothing clipped', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, { harness: true, live: false, admin: true }, { showFive: true, data: MAIN });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(overflow).toBe(false);
    const tops = await page.locator('.ar-do-next-tile').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    for (let i = 1; i < tops.length; i += 1) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
    const lay = await tileLayout(page);
    expect(lay.btnsInside).toBe(true);
    expect(lay.overflowHidden).toBe(false);
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'admin-390.png'), fullPage: true });
  });

  test('live: annual and trial eligible, lapsed is not', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: EMPTY });
    const elig = await page.evaluate((rows) => rows.map((d) => window.__arCritiqueTileEligible(d)), [
      EMPTY, TRIAL, LAPSED, { failed: true }
    ]);
    expect(elig).toEqual([true, true, false, true]);
  });

  test('live: headline uses spendable left; trial has no Buy more', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    fs.mkdirSync(shotDir, { recursive: true });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: BONUS });
    await expect(page.locator('[data-ar-critique-tile] .n')).toHaveText('8');
    await expect(page.locator('[data-ar-critique-tile] .t')).toHaveText('credits left');
    await expect(page.locator('[data-ar-critique-tile] a')).toContainText(['Get your first critique']);
    await page.screenshot({ path: path.join(shotDir, 'q1820-annual-credits.png'), fullPage: true });

    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: TRIAL });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('1');
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('left');
    await expect(page.locator('[data-ar-critique-tile] a')).toHaveCount(1);
    await expect(page.locator('[data-ar-critique-tile]')).not.toContainText(/Buy more/i);
    await page.screenshot({ path: path.join(shotDir, 'q1845-trial.png'), fullPage: true });
  });

  test('unlimited admin never shows x of 0; bonus row on annual', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    fs.mkdirSync(shotDir, { recursive: true });
    await open(page, { harness: true, live: true, admin: true }, { showFive: true, data: UNLIMITED });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Unlimited (admin)');
    await expect(page.locator('[data-ar-critique-tile]')).not.toContainText(/of 0/);
    await expect(page.locator('[data-ar-critique-tile]')).not.toContainText('Free this month');
    await page.screenshot({ path: path.join(shotDir, 'q1845-unlimited.png'), fullPage: true });

    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: BONUS_MAIN });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('2 of 2 left');
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Bonus credits');
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('6 left');
    await expect(page.locator('[data-ar-critique-tile]')).not.toContainText(/of 0/);
    await page.screenshot({ path: path.join(shotDir, 'q1845-annual-bonus.png'), fullPage: true });
  });

  test('Q1455 pack-aware tile 5 sub-text', async ({ page }) => {
    const shot = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1455-critique-labels';
    fs.mkdirSync(shot, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 400 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: TRIAL_PACKS });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('1 free trial critique · 5 from your packs');
    await expect(page.locator('[data-ar-critique-tile]')).not.toContainText('Annual members get');
    await page.screenshot({ path: path.join(shot, 'tile5-ruby-1440.png') });
    await page.setViewportSize({ width: 390, height: 700 });
    await page.screenshot({ path: path.join(shot, 'tile5-ruby-390.png') });

    await page.setViewportSize({ width: 1440, height: 400 });
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: ANNUAL_PACKS });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('2 free this month · 5 from your packs');
    await page.screenshot({ path: path.join(shot, 'tile5-annual-packs-1440.png') });

    await open(page, { harness: true, live: true, admin: true }, { showFive: true, data: NONE_PACKS });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('5 from your packs');
    await open(page, { harness: true, live: true, admin: false }, { showFive: true, data: TRIAL_ZERO });
    await expect(page.locator('[data-ar-critique-tile]')).toContainText('Annual members get 2 critiques a month');
  });
});
