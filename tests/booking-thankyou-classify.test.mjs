import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { classifyLine } = require('../lib/photo-critique/booking-thankyou-classify.js');

test('Alan decisions: RPS and calendar exclude; foundation packs qualify', () => {
  assert.equal(classifyLine({
    productName: 'RPS Courses - Independent RPS Mentoring',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/rps-mentoring-photography-course'
  }).action, 'exclude');
  assert.equal(classifyLine({
    productName: 'Calendar 2022 - UK Landscape Images',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/calendar-2022'
  }).action, 'exclude');
  assert.equal(classifyLine({
    productName: 'Foundation Digital Pack – 60 Modules',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/foundation-digital-pack-plus'
  }).action, 'qualify');
  assert.equal(classifyLine({
    productName: 'Alan Ranger Academy - Photography Foundation Course eBook',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/photography-foundation-course-ebook'
  }).action, 'qualify');
});

test('Squarespace titles qualify even when the product URL is not the public page', () => {
  assert.equal(classifyLine({
    productName: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    productUrl: 'https://alanranger.squarespace.com/commerce/products/abc'
  }).action, 'qualify');
  assert.equal(classifyLine({
    productName: 'Beginners Photography Course | 3 Weekly Evening Classes',
    productUrl: ''
  }).reason, 'course');
  assert.equal(classifyLine({
    productName: 'Online Photography Classes 121 - Zoom - Package Options',
    productUrl: ''
  }).reason, '121');
});

test('workshops, courses, 1-2-1 and Pick n Mix qualify; downloads unclassified', () => {
  assert.equal(classifyLine({
    productName: 'Woodland Photography Walk',
    productUrl: 'https://www.alanranger.com/photo-workshops-uk/woodland-photography-walk-warwickshire'
  }).action, 'qualify');
  assert.equal(classifyLine({
    productName: 'Beginners Photography Course',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/beginners-photography-course'
  }).action, 'qualify');
  assert.equal(classifyLine({
    productName: 'Annual Pick N Mix Subscription',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/annual-pick-n-mix-subscription'
  }).action, 'qualify');
  assert.equal(classifyLine({
    productName: 'Photography Gift Vouchers',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/photography-gift-vouchers'
  }).action, 'exclude');
  assert.equal(classifyLine({
    productName: '#02 Top 10 Tips',
    productUrl: 'https://www.alanranger.com/photography-services-near-me/02-top-10-tips-to-make-a-photograph'
  }).action, 'unclassified');
  assert.equal(classifyLine({
    productName: 'Mystery product',
    productUrl: 'https://www.alanranger.com/shop/unknown-sku'
  }).action, 'unclassified');
});

test('woodland, snowdonia, extra night, balance due', () => {
  assert.equal(classifyLine({
    productName: 'The Secret of WOODLAND PHOTOGRAPHY- 1-Day Jan, Apr, Aug, Oct',
    productUrl: ''
  }).reason, 'workshop');
  assert.equal(classifyLine({
    productName: 'SNOWDONIA Landscape Photography - Sat 6 - Sun 7 Mar 2027',
    productUrl: ''
  }).reason, 'workshop');
  assert.equal(classifyLine({
    productName: 'Extra Night B&B - Hartland Quay',
    productUrl: ''
  }).reason, 'addon');
  assert.equal(classifyLine({
    productName: 'Balance Due for Dorset 9-11 Apr 2027',
    productUrl: ''
  }).reason, 'workshop');
});
