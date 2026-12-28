import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { critiqueHandoffHref, HANDOFF_URL, LOGIN_URL } from '../lib/photo-critique/client-session.js';

const require = createRequire(import.meta.url);
const siteUrls = require('../lib/site-urls.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ROUTING_RE = /https:\/\/(?:www\.)?alanranger\.com\/(?:photo-critique-(?:test|review)|academy\/(?:login|dashboard|photo-critique-review)|book-a-photography-course-near-me)/g;
const SKIP_DIRS = new Set(['node_modules', '.git', 'archive', 'output', '.next']);

function stripSitePathBlocks(text) {
  return text.replace(/\/\/ SITE PATHS[\s\S]*?\/\/ END SITE PATHS/g, '');
}

function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function scanText(text, file) {
  const cleaned = stripComments(stripSitePathBlocks(text))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/href\s*=\s*["'][^"']+["']/gi, '');
  const hits = [];
  let m;
  const re = new RegExp(ROUTING_RE.source, 'g');
  while ((m = re.exec(cleaned))) hits.push({ file, match: m[0] });
  return hits;
}

function walk(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('tmp-')) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else if (/\.(js|mjs|cjs|jsx|html)$/.test(name) && !name.startsWith('.')) acc.push(full);
  }
  return acc;
}

function legacyCritiquePaths(site) {
  if (site.CRITIQUE_PAGE_LEGACY_PATHS) return site.CRITIQUE_PAGE_LEGACY_PATHS;
  if (site.CRITIQUE_PAGE_LEGACY) return [site.CRITIQUE_PAGE_LEGACY];
  return [];
}

function isAllowedLoginRedirect(raw, origin, site) {
  const u = new URL(raw, origin);
  if (u.origin !== origin) return false;
  if (u.pathname.indexOf(site.CRITIQUE_PAGE) === 0) return true;
  for (const leg of legacyCritiquePaths(site)) {
    if (u.pathname.indexOf(leg) === 0) return true;
  }
  if (u.pathname.indexOf('/academy/') === 0) return true;
  return false;
}

test('pack checkout return URL depends on who is buying', () => {
  const { packCheckoutAudience, packCheckoutReturnUrl, PATHS, APP_ORIGIN, SITE_ORIGIN } = siteUrls;
  assert.equal(packCheckoutAudience('demo_abc'), 'demo');
  assert.equal(packCheckoutAudience('mem_1', 'memberstack'), 'member');
  assert.equal(packCheckoutAudience('mem_1', 'session'), 'app');
  assert.equal(
    packCheckoutReturnUrl('ok', { audience: 'demo', credits: 5 }),
    `${APP_ORIGIN}${PATHS.CRITIQUE_DEMO}?pack=ok&n=5`
  );
  assert.equal(
    packCheckoutReturnUrl('cancelled', { audience: 'demo', credits: 5 }),
    `${APP_ORIGIN}${PATHS.CRITIQUE_DEMO}?pack=cancelled`
  );
  assert.equal(
    packCheckoutReturnUrl('ok', { audience: 'app', credits: 12 }),
    `${APP_ORIGIN}${PATHS.CRITIQUE_TOOL}?pack=ok&n=12`
  );
  const memberOk = packCheckoutReturnUrl('ok', { audience: 'member', credits: 5 });
  assert.ok(memberOk.startsWith(`${SITE_ORIGIN}${PATHS.CRITIQUE_PAGE}`));
  assert.match(decodeURIComponent(memberOk), /pack=ok&n=5/);
});

test('routing URLs resolve through lib/site-urls.js', () => {
  assert.equal(siteUrls.PATHS.CRITIQUE_PAGE, '/academy/photo-critique-review');
  assert.equal(siteUrls.CRITIQUE_PAGE_URL, 'https://www.alanranger.com/academy/photo-critique-review');
  assert.deepEqual(siteUrls.PATHS.CRITIQUE_PAGE_LEGACY_PATHS, [
    '/photo-critique-review',
    '/photo-critique-test'
  ]);
  assert.equal(siteUrls.HOME_URL, 'https://www.alanranger.com');
  assert.equal(siteUrls.LOGIN_URL, 'https://www.alanranger.com/academy/login');
  assert.equal(siteUrls.CRITIQUE_TOOL_URL, 'https://alanranger-modules.vercel.app/tools/photo-critique');
  assert.equal(siteUrls.BOOK_121_URL, siteUrls.BOOK_COURSE_URL);
  assert.equal(HANDOFF_URL, siteUrls.CRITIQUE_PAGE_URL);
  assert.equal(LOGIN_URL, siteUrls.LOGIN_URL);
});

test('handoff keeps return, resume and parent on /academy/photo-critique-review', () => {
  const back = 'https://alanranger-modules.vercel.app/tools/photo-critique?resume=abc&parent=def&return=keep';
  const href = critiqueHandoffHref(back);
  const u = new URL(href);
  assert.equal(u.origin, 'https://www.alanranger.com');
  assert.equal(u.pathname, '/academy/photo-critique-review');
  const ret = new URL(u.searchParams.get('return'));
  assert.equal(ret.searchParams.get('resume'), 'abc');
  assert.equal(ret.searchParams.get('parent'), 'def');
  assert.equal(ret.searchParams.get('return'), 'keep');
});

test('login snippet allowlist accepts critique paths and rejects other origins', () => {
  const html = fs.readFileSync(
    path.join(root, 'Squarespace Snippets/academy-login-squarespace-snippet-v1.html'),
    'utf8'
  );
  assert.match(html, /CRITIQUE_PAGE:\s*"\/academy\/photo-critique-review"/);
  assert.match(html, /CRITIQUE_PAGE_LEGACY_PATHS/);
  assert.match(html, /isAllowedLoginRedirect/);
  const origin = 'https://www.alanranger.com';
  const site = siteUrls.PATHS;
  assert.equal(isAllowedLoginRedirect(`${origin}/academy/photo-critique-review?return=/x`, origin, site), true);
  assert.equal(isAllowedLoginRedirect(`${origin}/photo-critique-review?return=/x`, origin, site), true);
  assert.equal(isAllowedLoginRedirect(`${origin}/photo-critique-test?return=/x`, origin, site), true);
  assert.equal(isAllowedLoginRedirect(`${origin}/academy/dashboard`, origin, site), true);
  assert.equal(isAllowedLoginRedirect('https://evil.example/photo-critique-review', origin, site), false);
});

test('guard fails on a planted hard-coded routing path', () => {
  const planted = "const x = 'https://www.alanranger.com/academy/login';";
  assert.ok(scanText(planted, 'plant.js').length >= 1);
});

test('repo has no new hard-coded routing URLs outside site-urls and snippet SITE PATHS', () => {
  const allow = new Set([
    path.join(root, 'lib', 'site-urls.js'),
    path.join(root, 'tests', 'site-urls.test.mjs')
  ]);
  const hits = [];
  for (const dir of ['lib', 'pages', 'api', 'scripts', 'tests', 'components', 'Squarespace Snippets']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      if (allow.has(file)) continue;
      if (file.includes(`${path.sep}archive${path.sep}`)) continue;
      hits.push(...scanText(fs.readFileSync(file, 'utf8'), path.relative(root, file)));
    }
  }
  assert.deepEqual(hits, []);
});