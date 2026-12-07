import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const siteUrls = require('../lib/site-urls.js');
const brand = require('../lib/brand-logo.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('brand logo constants come from site-urls and public files', () => {
  assert.equal(brand.HOME_URL, siteUrls.HOME_URL);
  assert.equal(brand.HOME_URL, siteUrls.SITE_ORIGIN);
  assert.equal(brand.ALT, 'Alan Ranger Photography');
  assert.equal(brand.OPACITY, 0.8);
  assert.equal(brand.WIDTH_UPLOAD, 150);
  assert.equal(brand.WIDTH_RESULTS, 120);
  assert.equal(brand.WIDTH_PHONE, 110);
  assert.ok(fs.existsSync(path.join(root, 'public', brand.WHITE_SRC.replace(/^\//, ''))));
  assert.ok(fs.existsSync(path.join(root, 'public', brand.BLACK_SRC.replace(/^\//, ''))));
});

test('brand logo is referenced from one module, not copied per page', () => {
  const upload = fs.readFileSync(path.join(root, 'pages/tools/photo-critique.js'), 'utf8');
  const results = fs.readFileSync(path.join(root, 'pages/tools/photo-critique/[id].js'), 'utf8');
  assert.match(upload, /from '\.\.\/\.\.\/components\/BrandLogo'/);
  assert.match(results, /from '\.\.\/\.\.\/\.\.\/components\/BrandLogo'/);
  assert.doesNotMatch(upload, /alanranger\.com["']/);
  assert.doesNotMatch(results, /alanranger\.com["']/);
});
