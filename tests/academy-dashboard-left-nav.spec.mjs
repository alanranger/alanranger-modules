/**
 * Academy dashboard left navigation (v2.3.0).
 *
 * Offline by default: the real do-next strip and dashboard snippets are served at
 * https://www.alanranger.com/academy/dashboard with Memberstack and the APIs mocked.
 *
 * Run (PowerShell; a non-local base URL stops the photo-critique dev server starting):
 *   $env:PLAYWRIGHT_BASE_URL='https://www.alanranger.com'
 *   npx playwright test academy-dashboard-left-nav
 *
 * Optional:
 *   AR_SCREENSHOT_DIR        where to save one screenshot per section
 *   AR_LIVE_PAID_STATE       Playwright storageState file for a paid test member
 *   AR_LIVE_TRIAL_STATE      Playwright storageState file for a trial test member
 * The live tests are skipped unless those files are provided (and only make sense
 * after the v2.3.0 block has been pasted into Squarespace).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DASH_FILE = 'Squarespace Snippets/academy-dashboard-snippet-v2-sends-bearer-token.html';
const STRIP_FILE = 'Squarespace Snippets/academy-do-next-strip-snippet-v2-sends-bearer-token.html';
const BASELINE_COMMIT = '523436b';
const DASH_URL = 'https://www.alanranger.com/academy/dashboard';
const API_HOST = 'alanranger-modules.vercel.app';
const SHOTS = process.env.AR_SCREENSHOT_DIR
  || 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-31-dashboard-left-nav';

const dashSnippet = fs.readFileSync(path.join(root, DASH_FILE), 'utf8');
const stripSnippet = fs.readFileSync(path.join(root, STRIP_FILE), 'utf8');

const SECTIONS = [
  ['summary', 'Summary'],
  ['core-modules', 'Core Modules'],
  ['exams', 'Exams & Certificates'],
  ['practise', 'Practise'],
  ['critiques', 'Photo Critiques'],
  ['feedback', 'Feedback & 1-2-1'],
  ['applied-learning', 'Applied Learning'],
  ['rps', 'RPS Accreditation'],
  ['advice', 'Advice'],
  ['help', 'Help'],
  ['tools', 'Tools'],
  ['account', 'My Account']
];
const PAID_SECTIONS = ['practise', 'applied-learning', 'rps', 'advice'];

const PLANS = {
  annual: { planId: 'pln_academy-annual-membership-h57x0h8g', priceId: 'prc_annual-membership-jj7y0h89', status: 'ACTIVE' },
  trial: { planId: 'pln_academy-trial-30-days--wb7v0hbh', priceId: 'prc_30-day-free-trial-mg18p0u9z', status: 'ACTIVE' }
};

const PRICING = {
  monthly_offer_enabled: true,
  annual: { gbp: 79, priceId: PLANS.annual.priceId },
  monthly: { gbp: 8.99, priceId: 'prc_monthly-membership-pdb5q02bj' }
};

function examTrack(label, prefix, count, passed, failed) {
  const modules = Array.from({ length: count }, (_, i) => {
    const status = i < passed ? 'passed' : i < passed + failed ? 'failed' : 'not_taken';
    return {
      moduleId: `${prefix}-${i + 1}`,
      name: `${label} exam ${i + 1}`,
      label: String(i + 1),
      status,
      bestScore: status === 'passed' ? 85 : status === 'failed' ? 55 : null,
      attempts: status === 'not_taken' ? 0 : 1
    };
  });
  return {
    label,
    total: count,
    modules,
    summary: { passedCount: passed, failedCount: failed, remainingCount: count - passed - failed, totalAttempts: passed + failed }
  };
}

const EXAMS = {
  trackOrder: ['foundation', 'composition_creative'],
  tracks: {
    foundation: examTrack('Foundation', 'foundation', 15, 4, 1),
    composition_creative: examTrack('Composition & Creative', 'composition', 15, 2, 0)
  },
  modules: examTrack('Foundation', 'foundation', 15, 4, 1).modules,
  summary: { passedCount: 4, failedCount: 1, remainingCount: 10, totalAttempts: 5 }
};

function memberJson() {
  const at = '2026-12-01T10:00:00.000Z';
  const module = (slug, cat) => [`/blog-on-photography/${slug}`, { cat, at, t: '' }];
  return {
    arAcademy: {
      modules: {
        opened: Object.fromEntries([
          module('what-is-exposure-in-photography', 'camera'),
          module('what-is-aperture-in-photography', 'camera'),
          module('what-is-shutter-speed', 'camera'),
          module('tripod-for-cameras-essential-guide', 'gear'),
          module('exposure-triangle-mastery-photography-practice-assignment', 'practice')
        ])
      },
      appliedLearning: { opened: { 'portraits-linkedin-headshots': { at }, 'light-logic-gear': { at } } },
      rps: { opened: { 'successful-panels': { at } } }
    },
    bookmarks: [{ title: 'Bookmarked lesson', url: 'https://www.alanranger.com/blog-on-photography/what-is-iso-in-photography', timestamp: at }],
    history: [{ title: 'Visited lesson', url: 'https://www.alanranger.com/blog-on-photography/what-is-shutter-speed', timestamp: at }]
  };
}

function apiBody(pathname) {
  if (pathname === '/api/academy/pricing') return PRICING;
  if (pathname === '/api/exams/progress') return EXAMS;
  if (pathname === '/api/academy-qa-questions-count') return { asked: 4, answered: 3, outstanding: 1 };
  if (pathname === '/api/photo-critique/list') {
    return { critiqued_total: 5, allowance: { plan: 'annual', left: 2, remaining: 2, allowance: 2, used_this_period: 0 } };
  }
  if (pathname === '/api/academy/trial-status') return { isExpiredTrial: false };
  return {};
}

async function installMocks(page, kind, { dashboard = dashSnippet, calls = [], navigations = [] } = {}) {
  const plan = PLANS[kind];
  const member = {
    id: `mem_${kind}`,
    createdAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    auth: { email: `${kind}@example.com` },
    customFields: { 'first-name': 'Test', 'last-name': kind },
    planConnections: [{ status: plan.status, active: true, planId: plan.planId, payment: { priceId: plan.priceId } }]
  };

  await page.addInitScript(({ member, json }) => {
    const store = { json };
    window.__checkouts = [];
    window.__alerts = [];
    window.alert = (message) => { window.__alerts.push(String(message)); };
    window.$memberstackDom = {
      getCurrentMember: async () => ({ data: member }),
      getMemberJSON: async () => ({ data: JSON.parse(JSON.stringify(store.json)) }),
      updateMemberJSON: async ({ json: next }) => { store.json = next; return { data: next }; },
      getMemberCookie: () => 'test-bearer-token',
      onAuthChange: () => {},
      openPlanBillingPortal: async () => {},
      logout: async () => {},
      purchasePlansWithCheckout: async (opts) => { window.__checkouts.push(opts.priceId); return { data: {} }; }
    };
  }, { member, json: memberJson() });

  const html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard</title>'
    + '<style>body{margin:0;font-family:Arial,sans-serif}</style></head><body><div id="siteWrapper"><main id="page">'
    + stripSnippet + dashboard + '</main></div></body></html>';

  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'www.alanranger.com' && url.pathname === '/academy/dashboard') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    }
    if (url.hostname === API_HOST && url.pathname.startsWith('/api/')) {
      const cors = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS'
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      calls.push({
        key: `${request.method()} ${url.pathname}`,
        query: url.search,
        headers: await request.allHeaders(),
        body: request.postData() || ''
      });
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(apiBody(url.pathname)) });
    }
    if (request.resourceType() === 'document') {
      navigations.push(request.url());
      return route.fulfill({ contentType: 'text/html', body: '<p>stub page</p>' });
    }
    return route.fulfill({ status: 200, body: '' });
  });
}

async function waitForDashboard(page) {
  await page.waitForSelector('.ar-academy-dashboard.is-ready');
  await page.waitForSelector('#ar-modules-mini-grid a.ar-module-cube', { state: 'attached' });
  await page.waitForSelector('#ar-exams-mini-grid .ar-exam-module-pill', { state: 'attached' });
  await page.waitForSelector('#ar-checklists-mini-grid .ar-checklist-cube', { state: 'attached' });
}

async function openDashboard(page, kind, { hash = '', ...options } = {}) {
  await installMocks(page, kind, options);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(DASH_URL + hash);
  await waitForDashboard(page);
  await expect(page.locator('.ar-nav__item')).toHaveCount(12);
  await expect(navItem(page, 'exams').locator('.ar-nav__pill')).toHaveText('6/30');
  return errors;
}

const navItem = (page, id) => page.locator(`.ar-nav__item[data-ar-nav="${id}"]`);
const section = (page, id) => page.locator(`[data-ar-section="${id}"]`);

async function expectOnlySection(page, id, label) {
  await expect(page.locator('h1.ar-nav-main__title')).toHaveText(label);
  await expect(page.locator('[data-ar-section]:visible')).toHaveCount(1);
  await expect(section(page, id)).toBeVisible();
  await expect(navItem(page, id)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.ar-nav__item[aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('#history-list')).toBeVisible();
  await expect(page.locator('#bookmarks-list')).toBeVisible();
}

async function screenshot(page, name) {
  const dir = fs.existsSync(path.dirname(SHOTS)) ? SHOTS : path.join(root, 'test-results', 'left-nav');
  fs.mkdirSync(dir, { recursive: true });
  await page.mouse.move(0, 0);
  await expect(page.locator('#ar-cube-tip')).toBeHidden();
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

test.describe('left navigation (offline harness)', () => {
  test.describe.configure({ timeout: 120000 });

  test('paid member at 1440: every section, counts, hash, activity, strip', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const errors = await openDashboard(page, 'annual');

    await expectOnlySection(page, 'summary', 'Summary');
    await expect(section(page, 'summary').locator('#ar-dashboard-catalog-summary [role="progressbar"]')).toBeVisible();
    await expect(section(page, 'summary').locator('#arp-academy-course-cta')).toBeVisible();
    for (const id of ['arp-modules-tile', 'ar-exams-tile', 'arp-practice-packs-tile', 'arp-checklists-tile',
      'arp-applied-learning-library-tile', 'arp-rps-accreditation-tile']) {
      await expect(section(page, 'summary').locator(`#${id}`)).toBeVisible();
    }
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.locator('.ar-nav__label')).toHaveText(SECTIONS.map(([, label]) => label));
    await expect(page.locator('.ar-nav__heading')).toHaveText('YOUR ACADEMY');
    await expect(page.locator('.ar-nav__lock')).toHaveCount(0);

    const pills = {
      'core-modules': '4/45', exams: '6/30', practise: /^\d+\/80$/, critiques: '2',
      'applied-learning': '2/50', rps: '1/10', advice: '5', help: '1', tools: '4'
    };
    await expect(navItem(page, 'summary').locator('.ar-nav__pill')).toHaveText(/^\d+%$/);
    for (const [id, value] of Object.entries(pills)) {
      await expect(navItem(page, id).locator('.ar-nav__pill')).toHaveText(value);
    }
    await expect(navItem(page, 'feedback').locator('.ar-nav__pill')).toBeHidden();
    await expect(navItem(page, 'account').locator('.ar-nav__pill')).toBeHidden();

    const navBox = await page.locator('.ar-nav').boundingBox();
    const mainBox = await page.locator('.ar-nav-main').boundingBox();
    expect(Math.round(navBox.width)).toBe(240);
    expect(Math.round(mainBox.x - (navBox.x + navBox.width))).toBe(24);
    expect((await navItem(page, 'summary').boundingBox()).height).toBeGreaterThanOrEqual(44);
    const strip = await page.locator('#ar-do-next-strip').count();
    expect(strip).toBe(1);
    expect(await page.evaluate(() => !document.querySelector('.ar-nav-shell #ar-do-next-strip'))).toBe(true);

    for (const [id, label] of SECTIONS) {
      await navItem(page, id).click();
      await expectOnlySection(page, id, label);
      expect(new URL(page.url()).hash).toBe(`#${id}`);
      await screenshot(page, `1440-${id}`);
    }
    await expect(page.locator('.ar-lock-panel:visible')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('titled tiles replace pop-ups and every original item is present', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openDashboard(page, 'annual', { hash: '#core-modules' });

    const core = section(page, 'core-modules');
    await expect(core.locator('.ar-tt-group')).toHaveCount(4);
    await expect(core.locator('.ar-tt:not([data-src-kind="framework"])')).toHaveCount(45);
    await expect(core.locator('.ar-tt[data-src-kind="framework"]')).toHaveCount(1);
    await expect(core.locator('.ar-tt-group__count')).toHaveText(['3/15 opened', '1/10 opened', '0/10 opened', '0/10 opened']);
    await expect(core.locator('.ar-tt-group__intro')).toHaveCount(4);
    await expect(core.locator('.ar-tt.is-opened')).toHaveCount(4);
    await expect(core.locator('.ar-tt .ar-tt__ttl').first()).toHaveText('What Is Exposure In Photography');
    await expect(core.locator('#arp-ebook-tile')).toBeVisible();

    await navItem(page, 'exams').click();
    const exams = section(page, 'exams');
    await expect(exams.locator('.ar-tt')).toHaveCount(30);
    await expect(exams.locator('.ar-tt.is-opened')).toHaveCount(6);
    await expect(exams.locator('.ar-tt.is-exam-failed')).toHaveCount(1);
    await expect(exams.locator('[data-ar-exam="details"]')).toBeVisible();
    await expect(exams.locator('[data-ar-exam="refresh"]')).toBeVisible();
    await expect(exams.getByRole('link', { name: /Results PDFs/ })).toHaveAttribute('href', /photography-exams-certification/);
    await exams.locator('[data-ar-exam="details"]').click();
    await expect(page.locator('#ar-exams-drawer')).toBeVisible();
    await page.locator('#ar-exams-drawer-close').click();

    await navItem(page, 'practise').click();
    const practise = section(page, 'practise');
    await expect(practise.locator('.ar-tt[data-src-kind="module"]')).toHaveCount(15);
    await expect(practise.locator('.ar-tt[data-src-kind="pack"]')).toHaveCount(30);
    await expect(practise.locator('.ar-tt[data-src-kind="checklist"]')).toHaveCount(35);
    await expect(practise.locator('.ar-sec-link')).toHaveText(['Go to practice pack page', 'Go to checklists page']);
    await practise.locator('[data-ar-goto="applied-learning"]').click();
    await expectOnlySection(page, 'applied-learning', 'Applied Learning');
    await expect(section(page, 'applied-learning').locator('.ar-tt-group')).toHaveCount(9);
    await expect(section(page, 'applied-learning').locator('.ar-tt')).toHaveCount(50);

    await navItem(page, 'rps').click();
    await expect(section(page, 'rps').locator('.ar-tt')).toHaveCount(10);
    await expect(section(page, 'rps').locator('.ar-tt.is-soon')).toHaveCount(4);

    expect(await page.locator('.ar-tt[title], .ar-tt-root .ar-tile__tip').count()).toBe(0);
    await expect(section(page, 'advice').locator('a[data-asset-link]')).toHaveCount(5);
    await navItem(page, 'account').click();
    await expect(section(page, 'account').locator('#arp-ms-tile')).toBeVisible();
    await expect(section(page, 'account').locator('#arp-bookmarks-tile')).toBeVisible();
    await navItem(page, 'feedback').click();
    await expect(section(page, 'feedback').getByText('Zoom sessions are paid bookings')).toBeVisible();
    await expect(section(page, 'feedback').locator('#arp-reference-feedback-tile .ar-tile__tip')).toHaveCSS('opacity', '1');
  });

  test('titled tiles track and open exactly like the original cubes', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const calls = [];
    const navigations = [];
    await openDashboard(page, 'annual', { hash: '#core-modules', calls, navigations });
    const beacons = () => calls.filter((c) => c.key === 'POST /api/academy/track-tile-open').map((c) => JSON.parse(c.body));

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      section(page, 'core-modules').locator('.ar-tt:not(.is-opened)[data-src-kind="module"]').first().click({ modifiers: ['Control'] })
    ]);
    await popup.close();
    // The module grid records the open in Member JSON, with the title read from data-ar-title.
    await expect.poll(() => page.evaluate(async () => {
      const json = (await window.$memberstackDom.getMemberJSON()).data;
      return json.arAcademy.modules.opened['/blog-on-photography/what-is-iso-in-photography']?.t;
    })).toBe('What Is Iso In Photography');
    await expect(navItem(page, 'core-modules').locator('.ar-nav__pill')).toHaveText('5/45');
    await expect(section(page, 'core-modules').locator('.ar-tt.is-opened')).toHaveCount(5);

    await navItem(page, 'applied-learning').click();
    const [appliedPopup] = await Promise.all([
      page.waitForEvent('popup'),
      section(page, 'applied-learning').locator('.ar-tt:not(.is-opened)').first().click({ modifiers: ['Control'] })
    ]);
    await appliedPopup.close();
    await expect(navItem(page, 'applied-learning').locator('.ar-nav__pill')).toHaveText('3/50');
    await expect.poll(() => beacons().filter((b) => b.section === 'appliedLearning').length).toBe(1);
    expect(beacons().find((b) => b.section === 'appliedLearning').title).toBe('Corporate Headshot Photography Guide for UK Photographers');

    await navItem(page, 'practise').click();
    await section(page, 'practise').locator('.ar-tt[data-src-kind="checklist"]').first().click();
    await expect.poll(() => navigations.length).toBeGreaterThan(0);
    expect(navigations.at(-1)).toMatch(/alanranger\.com\/blog-on-photography\//);
  });

  test('summary pop-ups are opaque and never stay stuck', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openDashboard(page, 'annual');
    await expect(section(page, 'summary').locator('[title]')).toHaveCount(0);
    const tip = page.locator('#ar-cube-tip');
    const cube = page.locator('#ar-modules-mini-grid a.ar-module-cube[data-module-number="1"]');

    await cube.hover();
    await expect(tip).toHaveText('What Is Exposure In Photography');
    await expect(tip).toHaveCSS('background-color', 'rgb(26, 22, 16)');
    await page.mouse.move(0, 0);
    await expect(tip).toBeHidden();

    await cube.hover();
    await expect(tip).toBeVisible();
    await page.evaluate(() => document.querySelector('[data-ar-nav="tools"]').click());
    await expect(tip).toBeHidden();

    await navItem(page, 'summary').click();
    await cube.hover();
    await page.mouse.wheel(0, 300);
    await expect(tip).toBeHidden();
  });

  test('trial member: locks and an upgrade panel with both prices', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const errors = await openDashboard(page, 'trial');
    await expect(page.locator('.ar-nav__lock')).toHaveCount(4);
    for (const id of PAID_SECTIONS) {
      await expect(navItem(page, id).locator('.ar-nav__lock')).toBeVisible();
      await navItem(page, id).click();
      const lockPanel = section(page, id).locator('.ar-lock-panel');
      await expect(lockPanel).toBeVisible();
      await expect(lockPanel).toContainText('£79/year');
      await expect(lockPanel).toContainText('£8.99/month');
      await screenshot(page, `1440-trial-${id}`);
    }

    await navItem(page, 'rps').click();
    await section(page, 'rps').locator('[data-ar-checkout="monthly"]').click();
    await expect.poll(() => page.evaluate(() => window.__checkouts)).toEqual(['prc_monthly-membership-pdb5q02bj']);
    await section(page, 'rps').locator('[data-ar-checkout="annual"]').click();
    await expect.poll(() => page.evaluate(() => window.__checkouts.at(-1))).toBe(PLANS.annual.priceId);

    await navItem(page, 'applied-learning').click();
    const lockedTile = section(page, 'applied-learning').locator('.ar-tt').first();
    await expect(lockedTile).toHaveClass(/is-paid-locked/);
    expect(await lockedTile.getAttribute('href')).toBeNull();
    await lockedTile.click();
    await expect.poll(() => page.evaluate(() => window.__alerts.length)).toBeGreaterThan(0);

    await navItem(page, 'practise').click();
    await expect(section(page, 'practise').locator('.ar-tt[data-src-kind="pack"].is-paid-locked')).toHaveCount(30);
    await expect(section(page, 'practise').locator('.ar-tt[data-src-kind="module"].is-paid-locked')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('mobile 390x844: Sections button opens, picks and closes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page, 'annual');
    const toggle = page.locator('.ar-nav__toggle');
    const list = page.locator('.ar-nav__panel');
    await expect(toggle).toHaveText(/Sections: Summary/);
    await expect(list).toBeHidden();

    for (const [id, label] of SECTIONS) {
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(list.locator('.ar-nav__item:visible')).toHaveCount(12);
      await navItem(page, id).click();
      await expect(list).toBeHidden();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toContainText(`Sections: ${label}`);
      await expectOnlySection(page, id, label);
      await screenshot(page, `390-${id}`);
    }
    const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.ar-nav-main .ar-tt, .ar-nav-main .ar-tile'))
      .filter((node) => node.offsetParent && node.getBoundingClientRect().right > window.innerWidth + 1).length);
    expect(overflow).toBe(0);
  });

  test('narrow desktop (900-1199) keeps the left menu with no sideways overflow', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await openDashboard(page, 'annual');
    for (const width of [900, 1024, 1199]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('.ar-nav__toggle')).toBeHidden();
      for (const [id] of SECTIONS) {
        await navItem(page, id).click();
        const overflow = await page.evaluate(() => {
          const right = document.querySelector('.ar-nav-main').getBoundingClientRect().right;
          return Array.from(document.querySelectorAll('.ar-nav-main *'))
            .filter((node) => node.offsetParent && !node.closest('.ar-catalog-metrics, .ar-badge-progress__bars')
              && node.getBoundingClientRect().right > right + 2)
            .map((node) => `${node.tagName}.${node.className}`).slice(0, 5);
        });
        expect(overflow, `${id} at ${width}`).toEqual([]);
      }
    }
    await page.setViewportSize({ width: 899, height: 900 });
    await expect(page.locator('.ar-nav__toggle')).toBeVisible();
  });

  test('lapsed (expired trial) keeps the existing lock and offers both prices', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await installMocks(page, 'trial');
    await page.goto(`${DASH_URL}?ar-test-expired=1`);
    const modal = page.locator('#ar-upgrade-modal');
    await expect(modal).toHaveClass(/is-open/);
    await expect(modal.locator('#ar-join-annual-cta')).toContainText('£79');
    await expect(modal.locator('#ar-join-monthly-cta')).toContainText('£8.99');
    await expect(page.locator('.ar-nav__lock')).toHaveCount(4);
    await expect(page.locator('h1.ar-nav-main__title')).toHaveText('Summary');
  });

  test('hash opens a section, beats the remembered one, and Back is not hijacked', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openDashboard(page, 'annual', { hash: '#exams' });
    await expectOnlySection(page, 'exams', 'Exams & Certificates');

    await navItem(page, 'tools').click();
    const historyLength = await page.evaluate(() => window.history.length);
    await navItem(page, 'help').click();
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength);

    await page.goto('about:blank');
    await page.goto(DASH_URL);
    await waitForDashboard(page);
    await expectOnlySection(page, 'help', 'Help');

    await page.goto('about:blank');
    await page.goto(`${DASH_URL}#rps`);
    await waitForDashboard(page);
    await expectOnlySection(page, 'rps', 'RPS Accreditation');

    await page.evaluate(() => { window.location.hash = '#academy-activity'; });
    await expectOnlySection(page, 'rps', 'RPS Accreditation');
  });

  test('makes the same API calls as the pre-navigation dashboard, Bearer only', async ({ browser }) => {
    let baseline;
    try {
      baseline = execFileSync('git', ['show', `${BASELINE_COMMIT}:${DASH_FILE}`], { cwd: root, maxBuffer: 20 * 1024 * 1024 }).toString('utf8');
    } catch {
      test.skip(true, 'baseline commit not available');
    }
    const run = async (dashboard) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      const calls = [];
      await installMocks(page, 'annual', { dashboard, calls });
      await page.goto(DASH_URL);
      await waitForDashboard(page);
      await page.waitForTimeout(7000);
      if (await page.locator('.ar-nav__item').count()) {
        for (const [id] of SECTIONS) await navItem(page, id).click();
        await page.waitForTimeout(1000);
      }
      await context.close();
      return calls;
    };
    const before = await run(baseline);
    const after = await run(dashSnippet);
    const keys = (calls) => [...new Set(calls.map((c) => c.key))].sort();
    expect(keys(after)).toEqual(keys(before));
    for (const call of after) {
      expect(call.headers['x-memberstack-id'], call.key).toBeUndefined();
      expect(call.query, call.key).not.toContain('memberId=');
      if (/progress|member-data|qa-questions|photo-critique|hue-test/.test(call.key)) {
        expect(call.headers.authorization, call.key).toBe('Bearer test-bearer-token');
      }
    }
  });
});

for (const [envName, kind] of [['AR_LIVE_PAID_STATE', 'paid'], ['AR_LIVE_TRIAL_STATE', 'trial']]) {
  test.describe(`live ${kind} member`, () => {
    const state = process.env[envName];
    test.skip(!state || !fs.existsSync(state || ''), `set ${envName} to a storageState file to run against the live page`);
    test.use({ storageState: state && fs.existsSync(state) ? state : undefined, viewport: { width: 1440, height: 1000 } });

    test('walks all 12 sections', async ({ page }) => {
      await page.goto(DASH_URL);
      await page.waitForSelector('.ar-nav__item', { timeout: 60000 });
      for (const [id, label] of SECTIONS) {
        await navItem(page, id).click();
        await expectOnlySection(page, id, label);
        await screenshot(page, `live-${kind}-1440-${id}`);
      }
      if (kind === 'trial') {
        for (const id of PAID_SECTIONS) {
          await navItem(page, id).click();
          await expect(section(page, id).locator('.ar-lock-panel')).toBeVisible();
        }
      }
    });
  });
}
