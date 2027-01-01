/**
 * Q1231 — v2.6.5 lapsed paid members stay on locked dashboard (no login bounce).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DASH_FILE = 'Squarespace Snippets/academy-dashboard-snippet-v2-sends-bearer-token.html';
const STRIP_FILE = 'Squarespace Snippets/academy-do-next-strip-snippet-v2-sends-bearer-token.html';
const DASH_URL = 'https://www.alanranger.com/academy/dashboard';
const API_HOST = 'alanranger-modules.vercel.app';
const SHOTS = process.env.AR_SCREENSHOT_DIR
  || 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q1231-lapsed-round2';

const dashSnippet = fs.readFileSync(path.join(root, DASH_FILE), 'utf8');
const stripSnippet = fs.readFileSync(path.join(root, STRIP_FILE), 'utf8');

const MONTHLY_PLAN_ID = 'pln_academy-monthly-membership-m45qt0c1z';
const MONTHLY_PRICE_ID = 'prc_monthly-membership-pdb5q02bj';
const PRICING = {
  monthly_offer_enabled: true,
  annual: { gbp: 79, priceId: 'prc_annual-membership-jj7y0h89' },
  monthly: { gbp: 8.99, priceId: MONTHLY_PRICE_ID }
};

function apiBody(pathname) {
  if (pathname === '/api/academy/pricing') return PRICING;
  if (pathname === '/api/exams/progress') {
    return { trackOrder: ['foundation'], tracks: {}, modules: [], summary: {} };
  }
  if (pathname === '/api/academy/member-data') {
    return { member_id: 'mem_lapsed', last_logins: [], last_login: null };
  }
  if (pathname === '/api/academy/trial-status') {
    return { isExpiredTrial: true, hasConverted: true, trialEndedAt: '2026-12-01T00:00:00.000Z' };
  }
  if (pathname === '/api/photo-critique/list') {
    return {
      critiqued_total: 0,
      allowance: {
        plan: 'none',
        purchased_left: 0,
        left: 0,
        monthly_left: 0
      }
    };
  }
  if (pathname === '/api/stripe/create-upgrade-checkout') {
    return { url: 'https://checkout.stripe.com/c/pay/test-annual' };
  }
  return {};
}

async function installMocks(page, member, query = '') {
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard</title>'
    + '<style>body{margin:0;font-family:Arial,sans-serif}</style></head><body><div id="siteWrapper"><main id="page">'
    + stripSnippet + dashSnippet + '</main></div></body></html>';

  await page.addInitScript(({ m }) => {
    window.$memberstackDom = {
      getCurrentMember: async () => ({ data: m }),
      getMemberCookie: () => 'test-bearer-token',
      onAuthChange: () => {},
      openPlanBillingPortal: async () => {},
      logout: async () => {},
      purchasePlansWithCheckout: async () => ({ data: { url: 'https://checkout.stripe.com/test-fixture' } })
    };
  }, { m: member });

  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'www.alanranger.com' && url.pathname === '/academy/dashboard') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    }
    if (url.hostname === API_HOST && url.pathname.startsWith('/api/')) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify(apiBody(url.pathname))
      });
    }
    if (url.hostname === 'checkout.stripe.com') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html><body><h1>Subscribe to Academy Annual Membership</h1><p>£79</p></body></html>'
      });
    }
    return route.fulfill({ status: 200, body: '' });
  });

  fs.mkdirSync(SHOTS, { recursive: true });
  await page.goto(DASH_URL + query);
}

test.describe('q1231 lapsed paid v2.6.5 fixture', () => {
  test('canceled monthly stays on dashboard with monthly ended copy', async ({ page }) => {
    const member = {
      id: 'mem_lapsed_monthly',
      createdAt: '2026-06-01T10:00:00.000Z',
      auth: { email: 'ruby@alanranger.com' },
      customFields: { 'first-name': 'Ruby', 'last-name': 'Test' },
      planConnections: [{
        status: 'CANCELED',
        active: false,
        planId: MONTHLY_PLAN_ID,
        currentPeriodEnd: Math.floor(Date.now() / 1000) - 86400,
        payment: { priceId: MONTHLY_PRICE_ID, status: 'CANCELED' }
      }]
    };
    const navigations = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });

    await installMocks(page, member);
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });

    expect(navigations.some((u) => /\/academy\/login/.test(u))).toBe(false);
    await expect(page.locator('body')).toHaveAttribute('data-ar-academy-state', 'expired-trial');
    await expect(page.locator('#ar-upgrade-modal-sub')).toContainText('monthly membership ended');
    await expect(page.locator('#ar-compare-col-status')).toHaveText('Your access now');
    await expect(page.locator('.ar-upgrade-modal__value-strip')).toContainText('30 exams');
    await expect(page.locator('.ar-upgrade-modal__value-strip')).toContainText('£79 a year or £8.99 a month');
    await expect(page.locator('.ar-cell-monthly').nth(7)).toContainText('Included');
    await expect(page.locator('.ar-upgrade-modal__reassure')).toContainText("Annual gives 12 months");
    await expect(page.locator('#ar-upgrade-banner-text')).not.toContainText('trial has ended');
    await expect(page.locator('#ar-upgrade-modal-sub')).not.toContainText('14-day trial');
    await expect(page.locator('#arp-ms-status')).toContainText('Monthly membership ended');
    await expect(page.locator('#arp-ms-rejoin')).toBeVisible();
    await expect(page.locator('#ar-dashboard-badge-progress')).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS, 'lapsed-monthly-locked.png'), fullPage: true });
  });

  test('locked nav opens upgrade panel instead of titled tiles', async ({ page }) => {
    const member = {
      id: 'mem_lapsed_monthly',
      createdAt: '2026-06-01T10:00:00.000Z',
      auth: { email: 'ruby@alanranger.com' },
      planConnections: [{
        status: 'CANCELED',
        active: false,
        planId: MONTHLY_PLAN_ID,
        currentPeriodEnd: Math.floor(Date.now() / 1000) - 86400,
        payment: { priceId: MONTHLY_PRICE_ID, status: 'CANCELED' }
      }]
    };
    await installMocks(page, member);
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await expect(page.locator('[data-ar-dash-id="core-modules"]')).toHaveAttribute('data-ar-locked-nav', '1');
    await page.locator('#ar-upgrade-modal').evaluate(function (el) { el.classList.remove('is-open'); });
    await page.locator('[data-ar-dash-id="core-modules"]').click({ force: true });
    await expect(page.locator('#ar-upgrade-modal')).toHaveClass(/is-open/);
    await expect(page.locator('#ar-dash-panel-summary')).toHaveClass(/is-active/);
    await expect(page.locator('#ar-dash-panel-core-modules')).not.toHaveClass(/is-active/);
    await page.screenshot({ path: path.join(SHOTS, 'lapsed-nav-lock-core.png'), fullPage: true });
  });

  test('?ar-test-lapsed=annual shows REWIND20 annual CTA', async ({ page }) => {
    const member = {
      id: 'mem_active_annual',
      createdAt: '2026-06-01T10:00:00.000Z',
      auth: { email: 'annual@example.com' },
      planConnections: [{
        status: 'ACTIVE',
        active: true,
        planId: 'pln_academy-annual-membership-h57x0h8g',
        payment: { priceId: 'prc_annual-membership-jj7y0h89' }
      }]
    };
    await installMocks(page, member, '?ar-test-lapsed=annual');
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await expect(page.locator('#ar-join-annual-cta')).toContainText('REWIND20');
    await expect(page.locator('#ar-upgrade-modal-sub')).toContainText('annual membership ended');
    await expect(page.locator('#ar-upgrade-modal-sub')).not.toContainText('14-day trial');
    await expect(page.locator('#ar-compare-col-status')).toHaveText('Your access now');
    await page.screenshot({ path: path.join(SHOTS, 'lapsed-annual-test-rewind20.png'), fullPage: true });
  });

  test('?ar-test-lapsed=past-due shows update payment strip', async ({ page }) => {
    const member = {
      id: 'mem_past_due',
      createdAt: '2026-06-01T10:00:00.000Z',
      auth: { email: 'pastdue@example.com' },
      planConnections: [{
        status: 'PAST_DUE',
        active: true,
        planId: MONTHLY_PLAN_ID,
        payment: { priceId: MONTHLY_PRICE_ID, status: 'PAST_DUE' }
      }]
    };
    await installMocks(page, member, '?ar-test-lapsed=past-due');
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await expect(page.locator('#ar-upgrade-past-due-actions')).toBeVisible();
    await expect(page.locator('#ar-compare-col-status')).toHaveText('Your access now');
    await expect(page.locator('#ar-upgrade-modal-title')).toContainText('payment needs attention');
    await page.screenshot({ path: path.join(SHOTS, 'lapsed-past-due-test.png'), fullPage: true });
  });

  test('lapsed monthly with pack credits unlocks Photo Critiques only', async ({ page }) => {
    const member = {
      id: 'mem_lapsed_monthly',
      createdAt: '2026-06-01T10:00:00.000Z',
      auth: { email: 'ruby@alanranger.com' },
      planConnections: [{
        status: 'CANCELED',
        active: false,
        planId: MONTHLY_PLAN_ID,
        currentPeriodEnd: Math.floor(Date.now() / 1000) - 86400,
        payment: { priceId: MONTHLY_PRICE_ID, status: 'CANCELED' }
      }]
    };
    await page.addInitScript(() => {});
    const html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard</title>'
      + '<style>body{margin:0;font-family:Arial,sans-serif}</style></head><body><div id="siteWrapper"><main id="page">'
      + stripSnippet + dashSnippet + '</main></div></body></html>';
    await page.addInitScript(({ m }) => {
      window.$memberstackDom = {
        getCurrentMember: async () => ({ data: m }),
        getMemberCookie: () => 'test-bearer-token',
        onAuthChange: () => {},
        openPlanBillingPortal: async () => {},
        logout: async () => {},
        purchasePlansWithCheckout: async () => ({ data: { url: 'https://checkout.stripe.com/test-fixture' } })
      };
    }, { m: member });
    await page.context().route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname === 'www.alanranger.com' && url.pathname === '/academy/dashboard') {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      }
      if (url.hostname === API_HOST && url.pathname.startsWith('/api/')) {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        let body = apiBody(url.pathname);
        if (url.pathname === '/api/photo-critique/list') {
          body = {
            critiqued_total: 1,
            allowance: {
              plan: 'none',
              purchased_left: 3,
              left: 3,
              pack_expires_label: '9 Dec 2027'
            }
          };
        }
        return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      }
      return route.fulfill({ status: 200, body: '' });
    });
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.goto(DASH_URL);
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await expect(page.locator('[data-ar-dash-id="critiques"]')).not.toHaveAttribute('data-ar-locked-nav', '1');
    await expect(page.locator('[data-ar-dash-id="core-modules"]')).toHaveAttribute('data-ar-locked-nav', '1');
    await expect(page.locator('#arp-photo-critiques-help-tile')).toContainText('Open Photo Critique');
    await expect(page.locator('#arp-photo-critiques-help-tile')).toContainText('3 pack critiques left');
    await page.screenshot({ path: path.join(SHOTS, 'lapsed-pack-credits.png'), fullPage: true });
  });

  test('canceled monthly still in paid period is Case A, never Annual', async ({ page }) => {
    const periodEnd = Math.floor(new Date('2027-01-29T16:54:50.000Z').getTime() / 1000);
    const member = {
      id: 'mem_ruby_grace',
      createdAt: '2026-01-01T10:00:00.000Z',
      auth: { email: 'ruby@alanranger.com' },
      customFields: { 'first-name': 'Ruby', 'last-name': 'Test' },
      planConnections: [
        {
          status: 'CANCELED',
          active: true,
          planId: MONTHLY_PLAN_ID,
          payment: { priceId: MONTHLY_PRICE_ID, status: 'PAID', nextBillingDate: String(periodEnd) }
        },
        {
          status: 'CANCELED',
          active: true,
          planId: 'pln_academy-annual-membership-h57x0h8g',
          payment: {
            priceId: 'prc_annual-membership-jj7y0h89',
            status: 'PAID',
            nextBillingDate: String(Math.floor(new Date('2027-12-29T16:55:00.000Z').getTime() / 1000))
          }
        }
      ]
    };
    await installMocks(page, member);
    await page.locator('.ar-dash-nav__btn[data-ar-dash-id="account"]').click();
    await expect(page.locator('#arp-ms-status')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('body')).not.toHaveAttribute('data-ar-academy-state', 'expired-trial');
    await expect(page.locator('#ar-upgrade-modal')).not.toHaveClass(/is-open/);
    await expect(page.locator('#arp-ms-status')).toContainText('Monthly membership');
    await expect(page.locator('#arp-ms-status')).toContainText('cancelled');
    await expect(page.locator('#arp-ms-status')).toContainText('access until');
    await expect(page.locator('#arp-ms-status')).not.toContainText('Annual member');
    await expect(page.locator('[data-ar-dash-id="core-modules"]')).not.toHaveAttribute('data-ar-locked-nav', '1');
    await page.screenshot({ path: path.join(SHOTS, 'ruby-case-a-monthly-cancelled.png'), fullPage: true });
  });

  test('?ar-test-expired=1 keeps trial copy', async ({ page }) => {
    const member = {
      id: 'mem_expired_trial',
      createdAt: '2026-12-01T10:00:00.000Z',
      auth: { email: 'expired@example.com' },
      planConnections: [{
        status: 'CANCELED',
        active: false,
        planId: 'pln_academy-trial-30-days--wb7v0hbh',
        payment: { status: 'CANCELED' }
      }]
    };
    await installMocks(page, member, '?ar-test-expired=1');
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await expect(page.locator('#ar-upgrade-modal-sub')).toContainText('trial ended');
    await expect(page.locator('#ar-compare-col-status')).toHaveText('Your access now');
    await page.screenshot({ path: path.join(SHOTS, 'expired-trial-locked.png'), fullPage: true });
  });

  test('Join annual with SAVE20 posts Stripe upgrade checkout', async ({ page }) => {
    const posts = [];
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('create-upgrade-checkout')) {
        posts.push(JSON.parse(req.postData() || '{}'));
      }
    });
    const member = {
      id: 'mem_expired_trial',
      createdAt: '2026-12-01T10:00:00.000Z',
      auth: { email: 'ruby@alanranger.com' },
      customFields: { 'first-name': 'Ruby', 'last-name': 'Test' },
      planConnections: [{
        status: 'CANCELED',
        active: false,
        planId: 'pln_academy-trial-30-days--wb7v0hbh',
        payment: { status: 'CANCELED' }
      }]
    };
    await installMocks(page, member, '?ar-test-expired=1');
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await page.waitForFunction(() => {
      var btn = document.getElementById('ar-join-annual-cta');
      var m = window.__arCurrentMember;
      var id = m && (m.id || (m.data && m.data.id));
      return !!(btn && btn.getAttribute('data-wired') === '1' && id);
    });
    await page.locator('#ar-join-annual-cta').click();
    await expect.poll(() => posts.length).toBeGreaterThan(0);
    expect(posts[0].memberId).toBe('mem_expired_trial');
    expect(posts[0].email).toBe('ruby@alanranger.com');
    expect(pageErrors.join('\n')).not.toMatch(/member is not defined/i);
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    await expect(page.locator('h1')).toContainText('Academy Annual');
    const q0101 = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/q0101-annual-button';
    fs.mkdirSync(q0101, { recursive: true });
    await page.screenshot({ path: path.join(q0101, 'fixture-join-annual-stripe.png'), fullPage: true });
  });

  test('lapsed annual Join annual posts Stripe checkout', async ({ page }) => {
    const posts = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('create-upgrade-checkout')) {
        posts.push(JSON.parse(req.postData() || '{}'));
      }
    });
    const member = {
      id: 'mem_lapsed_annual',
      createdAt: '2026-06-01T10:00:00.000Z',
      auth: { email: 'algenon@example.com' },
      customFields: { 'first-name': 'Algenon' },
      planConnections: [{
        status: 'CANCELED',
        active: false,
        planId: 'pln_academy-annual-membership-h57x0h8g',
        payment: { priceId: 'prc_annual-membership-jj7y0h89', status: 'CANCELED' }
      }]
    };
    await installMocks(page, member, '?ar-test-lapsed=annual');
    await page.waitForSelector('#ar-upgrade-modal.is-open', { timeout: 15000 });
    await expect(page.locator('#ar-join-annual-cta')).toContainText('REWIND20');
    await page.waitForFunction(() => document.getElementById('ar-join-annual-cta')?.getAttribute('data-wired') === '1');
    await page.locator('#ar-join-annual-cta').click();
    await expect.poll(() => posts.length).toBeGreaterThan(0);
    expect(posts[0].memberId).toBe('mem_lapsed_annual');
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
  });

  test('trial Choose a plan opens upgrade modal', async ({ page }) => {
    const member = {
      id: 'mem_trial',
      createdAt: '2026-12-20T10:00:00.000Z',
      auth: { email: 'ruby@alanranger.com' },
      planConnections: [{
        status: 'ACTIVE',
        active: true,
        planId: 'pln_academy-trial-30-days--wb7v0hbh',
        payment: { status: 'ACTIVE' }
      }]
    };
    await installMocks(page, member, '?ar-test-trial-days=9');
    await page.waitForSelector('#ar-trial-choose-plan', { timeout: 15000 });
    await page.locator('#ar-trial-choose-plan').click();
    await expect(page.locator('#ar-upgrade-modal')).toHaveClass(/is-open/);
    await expect(page).not.toHaveURL(/online-photography-course/);
  });
});