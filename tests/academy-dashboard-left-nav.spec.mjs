import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dashPath = path.join(root, 'Squarespace Snippets', 'academy-dashboard-snippet-v2-sends-bearer-token.html');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-nav-round4';
const launcherPath = path.join(root, 'Squarespace Snippets', 'photo-critique-launcher-code-block.html');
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
    : (opts.fresh ? '' : `try { history.replaceState(null, '', '#summary'); } catch (e) {}`);
  const storeBoot = opts.fresh
    ? `try { localStorage.removeItem('ar-dash-section-v1'); } catch (e) {}`
    : `try { localStorage.setItem('ar-dash-section-v1', ${JSON.stringify(opts.store || 'summary')}); } catch (e) {}`;
  return `<!doctype html><html class="ar-academy"><head><meta charset="utf-8">${styles.join('\n')}</head>
<body style="margin:0;background:#0b0f14;color:#f5f5f5;font-family:Arial,Helvetica,sans-serif">
<div id="ar-do-next-strip" style="padding:12px;background:#111;color:#fff">DO NEXT STRIP UNCHANGED</div>
${html}
<script>
${hashBoot}
${storeBoot}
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
    mods.innerHTML = '<div class="ar-module-category-row"><div class="ar-module-category-label">camera</div><div class="ar-module-category-cubes" style="display:flex; flex-wrap:wrap; gap:4px;"><a href="https://www.alanranger.com/mod-1" class="ar-module-cube status-opened" data-module-url="/mod-1" data-module-category="camera" title="Aperture">01</a><a href="https://www.alanranger.com/mod-2" class="ar-module-cube status-not-opened" data-module-url="/mod-2" data-module-category="camera" title="Shutter">02</a><a href="https://www.alanranger.com/mod-3" class="ar-module-cube status-not-opened" data-module-url="/mod-3" data-module-category="camera" title="ISO">03</a></div></div><div class="ar-module-category-row"><div class="ar-module-category-label">10 Composition Guide Modules</div><div class="ar-module-category-cubes"><a href="https://www.alanranger.com/blog-on-photography/photography-composition-framework" class="ar-module-cube ar-module-cube--framework status-opened" data-exclude-progress="1" data-module-url="/blog-on-photography/photography-composition-framework" data-module-number="0" data-module-category="composition" title="Composition Framework — SEE → FEEL → TECHNIQUE. How Intention, Restraint, Observation & Judgement connect the 10 lessons">0</a></div></div><div class="ar-module-category-row"><div class="ar-module-category-label">assignment</div><div class="ar-module-category-cubes"><a href="https://www.alanranger.com/mod-46" class="ar-module-cube status-not-opened" data-module-url="/mod-46" data-module-category="assignment" title="Assignment 1">46</a></div></div>';
  }
  var examsGrid = document.getElementById('ar-exams-mini-grid');
  if (examsGrid) {
    examsGrid.style.display = 'block';
    examsGrid.innerHTML = '<div class="ar-exam-track-section"><div class="ar-exam-track-section__label">FOUNDATION</div><div class="ar-exam-track-section__pills"><button type="button" class="ar-exam-module-pill status-passed" data-exam-pill="1" data-module-id="exposure" data-module-name="Exposure" data-module-status="passed">01</button></div></div>';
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
    if (id === 'critiques') continue;
    await page.locator(`.ar-dash-nav__btn[data-ar-dash-id="${id}"]`).click();
    await expect(page.locator('#ar-dash-heading')).toHaveText(label);
    await expect(page.locator(`[data-ar-dash-panel="${id}"]`)).toHaveClass(/is-active/);
    await expect(page.locator(`[data-ar-dash-panel="${id}"]`)).toBeVisible();
    for (const [other] of ITEMS) {
      if (other === id || other === 'critiques') continue;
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
    if (id === 'critiques') continue;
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
  await expect(page.locator('#ar-light-titled-grid .ar-fp-mod-btn')).toHaveCount(9);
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
  await expect(page.locator('#ar-applied-titled-grid .ar-applied-learning-category-row:visible')).toHaveCount(1);
  await expect(page.locator('#ar-applied-titled-grid')).toContainText('Portraits & Headshots');
  await expect(page.locator('#ar-applied-titled-grid .ar-applied-learning-category-row:visible')).not.toContainText('Product & Commercial');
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
  await expect(page.locator('#ar-rps-titled-grid .ar-dash-rps-group:visible')).toContainText('Mentoring');
  await expect(page.locator('#ar-rps-titled-grid .ar-dash-rps-group:visible')).not.toContainText('Coming soon');
  await expect(page.locator('#ar-rps-titled-grid .ar-dash-rps-group:visible')).not.toContainText('Panel Guides');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-rps-child.png'), fullPage: true });

  await page.setContent(fixtureHtml({ hash: 'rps/mentoring' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Mentoring');
  await expect(page.locator('[data-ar-dash-child="mentoring"]')).toHaveAttribute('aria-current', 'page');
});

test('section intros, larger subheads, spacer; Summary has no intro', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-dash-intro')).toBeHidden();

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"]').click();
  await expect(page.locator('#ar-dash-intro')).toBeVisible();
  await expect(page.locator('#ar-dash-intro')).toContainText('45 taught Foundation modules');
  const coreLabel = page.locator('#ar-core-titled-grid .ar-module-category-label').first();
  await expect(coreLabel).toBeVisible();
  const labelSize = await coreLabel.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(labelSize).toBeGreaterThanOrEqual(14);
  await expect(page.locator('#ar-core-titled-grid .ar-dash-cat-desc').first()).toContainText('Exposure, aperture');

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="practise"]').click();
  await expect(page.locator('#ar-dash-intro')).toContainText('Practice Packs');
  const footerGap = await page.locator('#ar-dash-footer').evaluate((el) => parseFloat(getComputedStyle(el).marginTop));
  expect(footerGap).toBeGreaterThanOrEqual(48);

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="summary"]').click();
  await expect(page.locator('#ar-dash-intro')).toBeHidden();
});

test('Composition Framework #00 paints opened and stays out of Core 45', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"] .ar-dash-nav__pill')).toHaveText('1 / 45');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"]').click();
  const fw = page.locator('#ar-core-titled-grid a[data-module-number="0"]');
  await expect(fw).toHaveAttribute('href', /photography-composition-framework/);
  await expect(fw).toHaveClass(/is-opened/);
  await expect(fw).toHaveAttribute('data-exclude-progress', '1');
});

test('titled tiles are real hrefs (no click-forward)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"]').click();
  const core = page.locator('#ar-core-titled-grid a.ar-fp-mod-btn').first();
  await expect(core).toHaveAttribute('href', 'https://www.alanranger.com/mod-1');
  const gridDisplay = await page.locator('#ar-core-titled-grid .ar-fp-mod-grid').first().evaluate((el) => getComputedStyle(el).display);
  expect(gridDisplay).toBe('grid');

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="exams"]').click();
  const exam = page.locator('#ar-exams-titled-grid .ar-fp-mod-btn').first();
  await expect(exam).toHaveAttribute('data-module-id', 'exposure');
  await expect(exam).toHaveAttribute('data-exam-href', /photography-exams-certification\?module=exposure/);

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="applied-learning"]').click();
  const applied = page.locator('#ar-applied-titled-grid a.ar-fp-mod-btn').first();
  await expect(applied).toHaveAttribute('href', /blog-on-photography/);

  await page.locator('[data-ar-dash-child="close-up-food"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Close-up & Food');
  await expect(page.locator('#ar-applied-titled-grid .ar-applied-learning-category-row:visible .ar-fp-mod-btn')).toHaveCount(3);

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="rps"]').click();
  const rps = page.locator('#ar-rps-titled-grid a.ar-fp-mod-btn').first();
  await expect(rps).toHaveAttribute('href', /alanranger\.com/);

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="advice"]').click();
  const advice = page.locator('#ar-advice-titled-grid a.ar-fp-mod-btn');
  await expect(advice).toHaveCount(5);
  await expect(advice.first()).toHaveAttribute('href', /how-to-back-up-photos/);
  await expect(advice.first()).toContainText(/Backing up photos/i);
});

test('Photo Critiques nav goes to CRITIQUE_PAGE and never activates a panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  const critiques = page.locator('.ar-dash-nav__btn[data-ar-dash-id="critiques"]');
  await expect(critiques).toBeVisible();
  await expect(critiques).not.toHaveClass(/is-active/);
  await Promise.all([
    page.waitForURL(/\/academy\/photo-critique-review\?go=1/, { timeout: 15000 }),
    critiques.click()
  ]);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-critiques-nav.png'), fullPage: true });
});

test('hash #critiques redirects; localStorage critiques falls back to Summary', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await Promise.all([
    page.waitForURL(/\/academy\/photo-critique-review\?go=1/, { timeout: 15000 }),
    page.setContent(fixtureHtml({ hash: 'critiques' }), { waitUntil: 'domcontentloaded' })
  ]);

  await page.setContent(fixtureHtml({ store: 'critiques' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Summary');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="summary"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="critiques"]')).not.toHaveClass(/is-active/);
});

test('titled tiles stay the same node for 30s then still navigate', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"]').click();
  const tile = page.locator('#ar-core-titled-grid a.ar-fp-mod-btn').first();
  await expect(tile).toHaveAttribute('href', 'https://www.alanranger.com/mod-1');
  const handle = await tile.elementHandle();
  await page.waitForTimeout(30000);
  const same = await page.evaluate((el) => !!(el && el.isConnected), handle);
  expect(same).toBe(true);
  await Promise.all([
    page.waitForURL(/\/mod-1/, { timeout: 15000 }),
    tile.click()
  ]);
});

test('hashchange and Back/Forward switch sections', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="rps"]').click();
  await expect(page.locator('#ar-dash-heading')).toHaveText('RPS Accreditation');
  await expect(page).toHaveURL(/#rps$/);
  await page.evaluate(() => { location.hash = 'feedback'; });
  await expect(page.locator('#ar-dash-heading')).toHaveText('Feedback & 1-2-1');
  await expect(page.locator('[data-ar-dash-panel="feedback"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#ar-dash-heading')).toHaveText('RPS Accreditation');
  await expect(page).toHaveURL(/#rps$/);
  await page.goForward();
  await expect(page.locator('#ar-dash-heading')).toHaveText('Feedback & 1-2-1');
});

test('RPS 04–06 have number badges; Feedback and Account have no dash pills', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="feedback"] .ar-dash-nav__pill')).toHaveCount(0);
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="account"] .ar-dash-nav__pill')).toHaveCount(0);
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="rps"]').click();
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn__ttl').first()).toContainText(/[A-Za-z]/);
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn__cnt').first()).toBeVisible();
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn__tile').first()).toContainText('#');
  await expect(page.locator('#ar-rps-titled-grid a[data-rps-link="how-to-plan-an-lrps-panel"]')).toContainText('2');
  await expect(page.locator('#ar-rps-titled-grid a[data-rps-link="how-to-plan-an-arps-panel"]')).toContainText('3');
  await expect(page.locator('#ar-rps-titled-grid a[data-rps-link="building-rps-panel-case-study"]')).toContainText('4');
  await expect(page.locator('#ar-rps-titled-grid a[data-rps-link="rps-mentoring-signup"]')).toContainText('1');
  await expect(page.locator('#ar-rps-titled-grid a[data-rps-link="monthly-assignment-mentoring"]')).toContainText('2');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-rps-badges.png'), fullPage: true });
});

test('Practise packs use Applied Learning opened/unopened colours', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await page.evaluate(() => {
    var src = document.getElementById('ar-practice-packs-mini-grid');
    src.innerHTML = '<div class="ar-practice-pack-category-row"><div class="ar-practice-pack-category-cubes">'
      + '<a class="ar-practice-pack-cube status-opened" data-pack-url="/p1" title="Pack One">01</a>'
      + '<a class="ar-practice-pack-cube status-not-opened" data-pack-url="/p2" title="Pack Two">02</a>'
      + '</div></div>';
    src.style.display = 'block';
    if (window.__arDashInvalidateTitled) window.__arDashInvalidateTitled(['ar-practise-packs-grid']);
    window.__arDashNavShow('practise', '', { skipHistory: true });
  });
  await page.waitForSelector('#ar-practise-packs-grid .ar-fp-mod-btn');
  const opened = page.locator('#ar-practise-packs-grid .ar-fp-mod-btn.is-opened').first();
  const unopened = page.locator('#ar-practise-packs-grid .ar-fp-mod-btn:not(.is-opened)').first();
  await expect(opened).toBeVisible();
  await expect(unopened).toBeVisible();
  const openedBg = await opened.evaluate((el) => getComputedStyle(el).backgroundColor);
  const unopenedBg = await unopened.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(openedBg).toBe('rgb(20, 40, 25)');
  expect(unopenedBg).not.toMatch(/229,\s*114,\s*0/);
  const unopenedCnt = await unopened.locator('.ar-fp-mod-btn__cnt').evaluate((el) => getComputedStyle(el).color);
  expect(unopenedCnt).toMatch(/229,\s*114,\s*0/);
});

test('every titled tab still has tiles after a catalog wipe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');

  const tabs = [
    ['core-modules', '#ar-core-titled-grid .ar-fp-mod-btn'],
    ['exams', '#ar-exams-titled-grid .ar-fp-mod-btn'],
    ['practise', '#ar-practise-assign-grid .ar-fp-mod-btn'],
    ['applied-learning', '#ar-applied-titled-grid .ar-fp-mod-btn'],
    ['light-and-logic', '#ar-light-titled-grid .ar-fp-mod-btn'],
    ['rps', '#ar-rps-titled-grid .ar-fp-mod-btn'],
    ['advice', '#ar-advice-titled-grid .ar-fp-mod-btn']
  ];
  for (const [id, sel] of tabs) {
    await page.locator('.ar-dash-nav__btn[data-ar-dash-id="' + id + '"]').click();
    await expect(page.locator(sel).first()).toBeVisible();
  }

  await page.evaluate(() => {
    if (window.__arDashInvalidateTitled) window.__arDashInvalidateTitled();
    if (window.__arDashNavRefresh) window.__arDashNavRefresh();
  });
  await expect(page.locator('#ar-advice-titled-grid .ar-fp-mod-btn').first()).toBeVisible();
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="rps"]').click();
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn').first()).toBeVisible();
  await expect(page.locator('#ar-rps-titled-grid')).toContainText('Panel Guides');
  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"]').click();
  await expect(page.locator('#ar-core-titled-grid .ar-fp-mod-btn').first()).toBeVisible();
});

test('RPS mentoring child and Applied children have tiles; spinner copy exists', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml({ hash: 'rps/mentoring' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Mentoring');
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn')).toHaveCount(2);
  await expect(page.locator('#ar-rps-titled-grid')).not.toContainText('Panel Guides');
  await page.screenshot({ path: path.join(SHOTS, 'v270-rps-mentoring-hash.png'), fullPage: true });

  await page.locator('[data-ar-dash-child="panel-guides"]').click();
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn')).toHaveCount(4);
  await expect(page.locator('#ar-rps-titled-grid .ar-fp-mod-btn').first()).toContainText('1');

  await page.setContent(fixtureHtml({ hash: 'applied-learning/portraits-headshots' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-applied-titled-grid .ar-fp-mod-btn').first()).toBeVisible();
  await expect(page.locator('#ar-applied-titled-grid')).toContainText('Portraits');
});

test('Advice tiles are not duplicated; Help has a chat button; pills; Continue; 2-line titles', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.setContent(fixtureHtml(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="advice"]').click();
  await expect(page.locator('#ar-advice-titled-grid .ar-fp-mod-btn')).toHaveCount(5);
  await expect(page.locator('#ar-advice-mount')).toHaveClass(/ar-advice-intro-only/);
  const hiddenLinks = await page.locator('#ar-advice-mount a[data-asset-link]').evaluateAll((els) => (
    els.every((el) => getComputedStyle(el).display === 'none')
  ));
  expect(hiddenLinks).toBe(true);
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="advice"] .ar-dash-nav__pill')).toContainText('/');
  await expect(page.locator('#ar-dash-continue-btn')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'v270-advice.png'), fullPage: true });

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="help"]').click();
  await expect(page.locator('#ar-help-mount')).toContainText('Open Robo-Ranger Chat');
  await expect(page.locator('.ar-dash-nav__btn[data-ar-dash-id="help"] .ar-dash-nav__pill')).toHaveCount(1);
  await page.screenshot({ path: path.join(SHOTS, 'v270-help.png'), fullPage: true });

  await page.locator('.ar-dash-nav__btn[data-ar-dash-id="core-modules"]').click();
  const ttl = page.locator('#ar-core-titled-grid .ar-fp-mod-btn__ttl').first();
  const clamp = await ttl.evaluate((el) => getComputedStyle(el).webkitLineClamp);
  expect(String(clamp)).toBe('2');
  await expect(page.locator('#ar-dash-continue-btn')).toContainText('Continue');
  await expect(page.locator('[data-ar-dash-filter="all"]')).toBeVisible();
});

test('new member with no hash lands on Core Modules', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml({ fresh: true }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await expect(page.locator('#ar-dash-heading')).toHaveText('Core Modules');
});

test('empty child grid shows Loading your tiles spinner', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(fixtureHtml({ hash: 'rps/mentoring' }), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__arDashNavShow === 'function');
  await page.evaluate(() => {
    var dest = document.getElementById('ar-rps-titled-grid');
    dest.innerHTML = '';
    dest.removeAttribute('data-ar-titled-built');
    dest.removeAttribute('data-ar-rps-layout');
    var mini = document.querySelector('.ar-rps-mini-grid');
    if (mini) mini.innerHTML = '';
    if (window.__arDashNavShow) window.__arDashNavShow('rps', 'mentoring', { skipHistory: true });
  });
  await expect(page.locator('#ar-rps-titled-grid .ar-dash-grid-spin')).toContainText('Loading your tiles');
});

test('launcher ?go=1 auto-opens the critique app', async ({ page }) => {
  const launch = fs.readFileSync(launcherPath, 'utf8');
  await page.route('https://alanranger-modules.vercel.app/api/photo-critique/create-session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'sess-test', is_admin: false })
    });
  });
  const html = '<!doctype html><html><head></head><body><script>' +
    'window.$memberstackDom={getMemberCookie:function(){return Promise.resolve("member-cookie");}};' +
    '</script>' + launch + '</body></html>';
  await page.route('https://www.alanranger.com/academy/photo-critique-review**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: html });
  });
  await page.goto('https://www.alanranger.com/academy/photo-critique-review?go=1', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/tools\/photo-critique/, { timeout: 20000 });
});
