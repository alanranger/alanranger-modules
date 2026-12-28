import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

process.env.CRITIQUE_SESSION_SECRET = process.env.CRITIQUE_SESSION_SECRET || 'test-secret';
const require = createRequire(import.meta.url);
const { shortEventName, mailKind, buildEmail1, buildEmail2, buildEmail2b } = require('../lib/photo-critique/booking-thankyou-mail.js');
const { parseEventDate, isOwnPurchase, buildSections } = require('../lib/photo-critique/booking-thankyou.js');
const { markTestMail, isTestSend, TEST_PREFIX, TEST_BANNER } = require('../lib/photo-critique/email-chrome.js');
const { bookingAcademyTrialUrl } = require('../lib/site-urls.js');

test('shortEventName drops brackets and shouty caps', () => {
  assert.equal(
    shortEventName('KENILWORTH Sunset Long Exposure Photography Workshop'),
    'Kenilworth Sunset Long Exposure Photography Workshop'
  );
  assert.equal(
    shortEventName('Beginners Photography Course | 3 Weekly Evening Classes'),
    'Beginners Photography Course'
  );
});

test('email 2 uses the real weekday, not Saturday, and not woodland walk', () => {
  const invite = {
    name: 'Sam Test',
    email: 'info+booking-critique-test@alanranger.com',
    product_title: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    event_date: '2027-04-14',
    access_expires_at: '2027-05-14T12:00:00.000Z',
    token: 't'
  };
  assert.equal(mailKind(invite), 'workshop');
  const mail = buildEmail2(invite);
  assert.match(mail.subject, /Wednesday/);
  assert.match(mail.html, /Critique my photo from Wednesday/);
  assert.match(mail.text, /Critique my photo from Wednesday/);
  assert.match(mail.html, /Kenilworth Sunset Long Exposure Photography Workshop/);
  assert.doesNotMatch(mail.html, /woodland walk/i);
  assert.doesNotMatch(mail.text, /Saturday/);
  assert.doesNotMatch(mail.html, /on the workshop/);
});

test('email 1 course wording is not workshop; plan has no reminder copy', () => {
  const course = buildEmail1({
    name: 'Sam Test',
    email: 'a@b.c',
    product_title: 'Beginners Photography Course | 3 Weekly Evening Classes',
    event_date: '2027-01-28',
    access_expires_at: '2027-02-28T12:00:00.000Z',
    token: 't'
  });
  assert.match(course.html, /seeing you on the Beginners Photography Course/);
  assert.doesNotMatch(course.html, /on the workshop/);
  const pack = buildEmail1({
    name: 'Sam Test',
    email: 'a@b.c',
    product_title: 'Foundation Digital Pack – 60 Modules',
    token: 't',
    access_expires_at: '2027-02-01T12:00:00.000Z'
  });
  assert.match(pack.html, /Thank you for your purchase/);
});

test('parseEventDate uses last session from calendar, never the order date', () => {
  const last = parseEventDate({
    productName: 'Beginners Photography Course 7 Jan 2027 and 28 Jan 2027'
  }, '2026-12-01');
  assert.equal(last.date, '2027-01-28');
  assert.equal(last.rule, 'last_session');
  const order3403 = parseEventDate({
    productName: 'Beginners Photography Course | 3 Weekly Evening Classes',
    variantOptions: [{ optionName: 'Dates', value: '3wks Mondays - Jan 11 - Jan 25 Coventry' }]
  }, '2026-12-27T09:51:29.179Z');
  assert.equal(order3403.start, '2027-01-11');
  assert.equal(order3403.date, '2027-01-25');
  assert.equal(order3403.rule, 'last_session');
  const none = parseEventDate({
    productName: 'Beginners Photography Course | 3 Weekly Evening Classes'
  }, '2026-12-01');
  assert.equal(none.date, null);
  assert.equal(none.rule, null);
  const fallback = parseEventDate({
    productName: 'Beginners Photography Course',
    variantOptions: [{ optionName: 'Dates', value: 'Jan 11' }]
  }, '2026-12-27', []);
  assert.equal(fallback.start, '2027-01-11');
  assert.equal(fallback.date, '2027-01-25');
  assert.equal(fallback.rule, 'start_plus_2_weeks');
  const lightroom = parseEventDate({
    productName: 'Lightroom Classic Photo Editing Classes',
    variantOptions: [{ optionName: 'Dates', value: 'Jan 12' }]
  }, '2026-12-27');
  assert.equal(lightroom.start, '2027-01-12');
  assert.equal(lightroom.date, '2027-01-26');
  assert.equal(lightroom.rule, 'last_session');
  const walk = parseEventDate({
    productName: 'Woodland Photography Walk'
  }, '2026-12-01');
  assert.equal(walk.date, null);
  assert.equal(walk.rule, null);
});

test('workshop dates from variant and calendar', () => {
  const devon = parseEventDate({
    productName: 'DEVON Landscape Photography Workshop - 4 Days Hartland Quay'
  }, '2026-12-28');
  assert.equal(devon.start, '2027-02-25');
  assert.equal(devon.date, '2027-02-28');
  const chesterton = parseEventDate({
    productName: 'Chesterton Windmill Photography Workshops - Warwickshire',
    variantOptions: [{ optionName: 'Dates', value: 'Sat 9th Jan 2027' }]
  }, '2026-12-20');
  assert.equal(chesterton.date, '2027-01-09');
  const march = parseEventDate({
    productName: 'Chesterton Windmill Photography Workshops - Warwickshire',
    variantOptions: [{ optionName: 'Dates', value: 'Thu 25th Mar 2027' }]
  }, '2026-12-20');
  assert.equal(march.date, '2027-03-25');
  const wood = parseEventDate({
    productName: 'The Secret of WOODLAND PHOTOGRAPHY- 1-Day Jan, Apr, Aug, Oct',
    variantOptions: [{ optionName: 'Dates', value: 'Sun 10 Jan 2027' }]
  }, '2026-12-11');
  assert.equal(wood.date, '2027-01-10');
  const snow = parseEventDate({
    productName: 'SNOWDONIA Landscape Photography - Sat 6 - Sun 7 Mar 2027'
  }, '2026-12-27');
  assert.equal(snow.start, '2027-03-06');
  assert.equal(snow.date, '2027-03-07');
  const dorset = parseEventDate({
    productName: 'Balance Due for Dorset 9-11 Apr 2027'
  }, '2026-12-27');
  assert.equal(dorset.start, '2027-04-09');
  assert.equal(dorset.date, '2027-04-11');
});

test('own test, hide before start, fold one email', () => {
  assert.equal(isOwnPurchase({
    customerEmail: 'info@alanranger.com',
    billingAddress: { firstName: 'Someone', lastName: 'Else' }
  }), true);
  assert.equal(isOwnPurchase({
    customerEmail: 'sam@example.com',
    billingAddress: { firstName: 'Alan', lastName: 'Ranger' }
  }), true);
  assert.equal(isOwnPurchase({
    customerEmail: 'sam@example.com',
    billingAddress: { firstName: 'Sam', lastName: 'Test' }
  }), false);
  const sections = buildSections([
    { order_id: 'old', verdict: 'before_start_date', name: 'Old' },
    {
      order_id: 'a', person_key: 'w1', verdict: 'qualify', name: 'Wes',
      product: 'Snowdonia', event_date: '2027-03-07', event_start: '2027-03-06', order_date: '2026-12-26'
    },
    {
      order_id: 'b', person_key: 'w1', verdict: 'qualify', name: 'Wes',
      product: 'Dorset balance', event_date: '2027-04-11', event_start: '2027-04-09', order_date: '2026-12-27'
    },
    { order_id: 'c', verdict: 'excluded', exclude_reason: 'addon', name: 'Add', product: 'Extra Night' }
  ], [{ order_id: 'x', decision: 'ignored' }]);
  assert.equal(sections.counts.go, 1);
  assert.equal(sections.go[0].one_email_only, true);
  assert.equal(sections.go[0].event_date, '2027-03-07');
  assert.equal(sections.counts.wont, 1);
  assert.equal(sections.wont[0].reason.includes('Add-on'), true);
});

test('email 1 shows the course start date', () => {
  const mail = buildEmail1({
    name: 'Sam Test',
    email: 'a@b.c',
    product_title: 'Beginners Photography Course | 3 Weekly Evening Classes',
    event_date: '2027-01-25',
    event_start: '2027-01-11',
    access_expires_at: '2027-02-24T12:00:00.000Z',
    token: 't'
  });
  assert.match(mail.html, /Starts 11 Jan 2027/);
  assert.match(mail.text, /Starts 11 Jan 2027/);
});

test('live customer booking_thank_you mail has no TEST prefix or banner', () => {
  const mail = buildEmail1({
    name: 'Ignatius',
    email: 'customer@example.com',
    product_title: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    event_date: '2027-04-14',
    access_expires_at: '2027-05-14T12:00:00.000Z',
    token: 't'
  });
  const marked = markTestMail(mail, { source: 'booking_thank_you', liveEnabled: true });
  assert.equal(marked.subject.startsWith(TEST_PREFIX), false);
  assert.equal(marked.html.includes(TEST_BANNER), false);
  assert.equal(marked.text.includes(TEST_BANNER), false);
});

test('booking emails include Academy trial line unless academy_member', () => {
  const base = {
    name: 'Sam Test',
    email: 'a@b.c',
    product_title: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    event_date: '2027-04-14',
    access_expires_at: '2027-05-14T12:00:00.000Z',
    token: 't'
  };
  const trial = bookingAcademyTrialUrl();
  const e1 = buildEmail1(base);
  assert.match(e1.html, /2 free critiques every month/);
  assert.match(e1.html, new RegExp(escRe(trial)));
  const member = buildEmail1({ ...base, academy_member: true });
  assert.doesNotMatch(member.html, /Start your free 14-day trial/);
  const e2 = buildEmail2(base);
  const zoomPos = e2.html.indexOf('Book a Zoom lesson');
  const academyPos = e2.html.indexOf('Start your free 14-day trial');
  const rulePos = e2.html.indexOf('border-top:1px solid #eceef0');
  const reviewPos = e2.html.indexOf('Leave a Google review');
  assert.ok(zoomPos > -1 && academyPos > zoomPos && rulePos > academyPos && reviewPos > rulePos);
  assert.match(buildEmail2b(base).html, /2 free critiques every month/);
});

function escRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('automatic fixture plus-address is not TEST', () => {
  const mail = buildEmail1({
    name: 'Auto Check',
    email: 'info+booking-auto-check@alanranger.com',
    product_title: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    event_date: '2027-04-14',
    access_expires_at: '2027-05-14T12:00:00.000Z',
    token: 't'
  });
  const marked = markTestMail(mail, { source: 'booking_thank_you' });
  assert.equal(isTestSend({ source: 'booking_thank_you' }), false);
  assert.equal(marked.subject.startsWith(TEST_PREFIX), false);
  assert.equal(marked.html.includes(TEST_BANNER), false);
});

test('approval-screen live send is not TEST even when live_enabled is false', () => {
  const mail = buildEmail1({
    name: 'Ignatius',
    email: 'info+booking-send-check@alanranger.com',
    product_title: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    event_date: '2027-04-14',
    access_expires_at: '2027-05-14T12:00:00.000Z',
    token: 't'
  });
  const marked = markTestMail(mail, { source: 'booking_thank_you', liveEnabled: false });
  assert.equal(isTestSend({ liveEnabled: false }), false);
  assert.equal(marked.subject.startsWith(TEST_PREFIX), false);
  assert.equal(marked.html.includes(TEST_BANNER), false);
});

test('replay and plus-address sends get [TEST] and the grey banner', () => {
  const mail = buildEmail1({
    name: 'Ignatius',
    email: 'info+booking-critique-test@alanranger.com',
    product_title: 'KENILWORTH Sunset Long Exposure Photography Workshop',
    event_date: '2027-04-14',
    access_expires_at: '2027-05-14T12:00:00.000Z',
    token: 't',
    test_recipient: 'info+booking-critique-test@alanranger.com'
  });
  const marked = markTestMail(mail, { source: 'booking_thankyou_test', liveEnabled: false, replay: true });
  assert.equal(marked.subject.startsWith(TEST_PREFIX), true);
  assert.equal(marked.html.includes(TEST_BANNER), true);
  assert.equal(marked.text.includes(TEST_BANNER), true);
});
