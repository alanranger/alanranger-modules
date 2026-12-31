import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-nav-children';
fs.mkdirSync(SHOTS, { recursive: true });

const ITEMS = [
  ['summary', 'Summary'],
  ['core-modules', 'Core Modules'],
  ['exams', 'Exams & Certificates'],
  ['practise', 'Practise'],
  ['critiques', 'Photo Critiques'],
  ['feedback', 'Feedback & 1-2-1'],
  ['applied-learning', 'Applied Learning'],
  ['light-and-logic', 'Light & Logic'],
  ['rps', 'RPS Accreditation'],
  ['advice', 'Advice'],
  ['help', 'Help'],
  ['tools', 'Tools'],
  ['account', 'My Account']
];

function fixtureHtml(opts = {}) {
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
  const trial = !!opts.trial;
  const hashBoot = opts.hash
    ? `try { history.replaceState(null, '', '#${opts.hash}'); } catch (e) {}`
    : '';
  return `<!doctype html><html class="ar-academy"><head><meta charset="utf-8">${styles.join('\n')}</head>
<body style="margin:0;background:#0b0f14;color:#f5f5f5;font-family:Arial,Helvetica,sans-serif">
<div id="ar-do-next-strip" style="padding:12px;background:#111;color:#fff">DO NEXT STRIP UNCHANGED</div>
${html}
<script>
${hashBoot}
(function(){
  var dash = document.querySelector('.ar-academy-dashboard');
  if (dash) dash.classList.add('is-ready');
  var packs = document.getElementById('arp-practice-packs-tile');
  if (packs && ${trial}) packs.classList.add('is-disabled');
  var cat = document.getElementById('ar-dashboard-catalog-summary');
  if (cat) cat.textContent = '215 links · 12%';
  var ex = document.getElementById('ar-exams-progress-title');
  if (ex) ex.textContent = '2/30';
  var rem = document.getElementById('arp-pc-remaining-count');
  if (rem) rem.textContent = ${trial} ? '1' : '∞';
  var ap = document.getElementById('ar-applied-learning-progress-title');
  if (ap) ap.textContent = '0/50 opened';
  var rp = document.getElementById('ar-rps-progress-title');
  if (rp) rp.textContent = '0/10 opened';
  var qa = document.getElementById('qa-outstanding-count');
  if (qa) qa.textContent = '3';
  var mods = document.getElementById('ar-modules-mini-grid');
  if (mods) {
    mods.style.display = 'block';
    mods.innerHTML = '<div class="ar-module-category-row"><div class="ar-module-category-label">camera</div><div class="ar-module-category-cubes"><a class="ar-module-cube status-opened" data-module-category="camera" title="Aperture">01</a></div></div><div class="ar-module-category-row"><div class="ar-module-category-label">assignment</div><div class="ar-module-category-cubes"><a class="ar-module-cube status-not-opened" data-module-category="assignment" title="Assignment 1">46</a></div></div>';
  }
})();
${navJs}
</script>
</body></html>`;
}

test('desktop 1440: Summary active, 12 sections, hash, bookmarks under each', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id]')).toHaveCount(13);

  const summaryBtn = page.locator('.ar-dash-nav__btn[data-ar-dash-id="summary"]');
  await expect(summaryBtn).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Summary');
  await expect(page.locator('#ar-dash-panel-summary')).toBeVisible();
  await expect(page.locator('#ar-do-next-strip')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'desktop-summary.png'), fullPage: true });

  for (const [id, label] of ITEMS) {
    await page.locator(`.ar-dash-nav__btn[data-ar-dash-id="${id}"]`).click();
    await expect(page.locator('#ar-dash-heading')).toHaveText(label);
    await expect(page.locator(`[data-ar-dash-panel="${id}"]`)).toHaveClass(/is-active/);
    await expect(page.locator(`[data-ar-dash-panel="${id}"]`)).toBeVisible();
    for (const [other] of ITEMS) {
      if (other === id) continue;
      await expect(page.locator(`[data-ar-dash-panel="${other}"]`)).toBeHidden();
    }
    await expect(page).toHaveURL(new RegExp('#' + id));
    await expect(page.locator('#academy-activity')).toBeVisible();
    await expect(page.locator('#academy-activity')).toContainText('Last 10 Pages Visited');
    await expect(page.locator('#academy-activity')).toContainText('Bookmarked Pages');
    await page.screenshot({ path: path.join(SHOTS, `desktop-${id}.png`), fullPage: true });
  }
});

test('trial locks paid nav items and still opens the section', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml({ trial: true }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="practise"]')).toContainText('🔒');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="light-and-logic"]')).toContainText('🔒');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="practise"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Practise');
  await expect(page.locator('[data-ar-dash-panel="practise"]')).toBeVisible();
});

test('mobile 390: Sections button opens, picks, closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  const btn = page.locator('#ar-dash-sections-btn');
  await expect(btn).toBeVisible();
  await expect(page.locator('#ar-dash-nav')).not.toHaveClass(/is-open/);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="tools"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Tools');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await expect(btn).toContainText('Sections: Tools');
  await page.screenshot({ path: path.join(SHOTS, 'mobile-tools.png'), fullPage: true });

  for (const [id] of ITEMS) {
    await btn.click();
    await page.locator(`.ar-dash-nav__btn[data-ar-dash-id="${id}"]`).click();
    await page.screenshot({ path: path.join(SHOTS, `mobile-${id}.png`), fullPage: true });
  }
});

test('hash #exams opens Exams on fresh load', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml({ hash: 'exams' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="exams"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Exams & Certificates');
});

test('Light & Logic is its own section; Applied Learning drops that row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="light-and-logic"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Light & Logic');
  await expect(page.locator('#ar-light-titled-grid .ar-applied-learning-cube')).toHaveCount(9);
  await expect(page.locator('#ar-applied-titled-grid')).toBeHidden();
  await page.screenshot({ path: path.join(SHOTS, 'desktop-light-and-logic.png'), fullPage: true });

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="applied-learning"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Applied Learning');
  await expect(page.locator('#ar-applied-titled-grid')).toContainText('Portraits & Headshots');
  await expect(page.locator('#ar-applied-titled-grid')).not.toContainText('Light & Logic');
  await expect(page.locator('[data-ar-dash-child]')).toHaveCount(8);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-applied-parent.png'), fullPage: true });

  await page.locator('[data-ar-dash-child="portraits-headshots"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Portraits & Headshots');
  await expect(page.locator('#ar-dash-crumb')).toHaveText('Applied Learning ›');
  await expect(page).toHaveURL(/#applied-learning\/portraits-headshots/);
  await expect(page.locator('#ar-applied-titled-grid .ar-applied-learning-category-row')).toHaveCount(1);
  await expect(page.locator('#ar-applied-titled-grid')).toContainText('Portraits & Headshots');
  await expect(page.locator('#ar-applied-titled-grid')).not.toContainText('Product & Commercial');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-applied-child.png'), fullPage: true });

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="summary"]').click();
  await expect(page.locator('[data-ar-dash-child]')).toHaveCount(0);
});

test('RPS children and #rps/mentoring fresh load', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="rps"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('RPS Accreditation');
  await expect(page.locator('#ar-rps-titled-grid')).toContainText('Panel Guides');
  await expect(page.locator('#ar-rps-titled-grid')).toContainText('Mentoring');
  await expect(page.locator('#ar-rps-titled-grid')).toContainText('Coming soon');
  await expect(page.locator('[data-ar-dash-child]')).toHaveCount(2);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-rps-parent.png'), fullPage: true });

  await page.locator('[data-ar-dash-child="mentoring"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Mentoring');
  await expect(page.locator('#ar-dash-crumb')).toHaveText('RPS Accreditation ›');
  await expect(page).toHaveURL(/#rps\/mentoring/);
  await expect(page.locator('#ar-rps-titled-grid')).toContainText('Mentoring');
  await expect(page.locator('#ar-rps-titled-grid')).not.toContainText('Coming soon');
  await expect(page.locator('#ar-rps-titled-grid')).not.toContainText('Panel Guides');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-rps-child.png'), fullPage: true });

  await page.setContent(fixtureHtml({ hash: 'rps/mentoring' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Mentoring');
  await expect(page.locator('[data-ar-dash-child="mentoring"]')).toHaveAttribute('aria-current', 'page');
});
