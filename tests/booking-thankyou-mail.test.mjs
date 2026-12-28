import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

process.env.CRITIQUE_SESSION_SECRET = process.env.CRITIQUE_SESSION_SECRET || 'test-secret';
const require = createRequire(import.meta.url);
const { shortEventName, mailKind, buildEmail1, buildEmail2 } = require('../lib/photo-critique/booking-thankyou-mail.js');
const { parseEventDate } = require('../lib/photo-critique/booking-thankyou.js');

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

test('parseEventDate uses last session, or start + 3 weeks for courses', () => {
  const last = parseEventDate({
    productName: 'Beginners Photography Course 7 Jan 2027 and 28 Jan 2027'
  }, '2026-12-01');
  assert.equal(last.date, '2027-01-28');
  assert.equal(last.rule, 'last_session');
  const none = parseEventDate({
    productName: 'Beginners Photography Course | 3 Weekly Evening Classes'
  }, '2026-12-01');
  assert.equal(none.date, '2026-12-22');
  assert.equal(none.rule, 'start_plus_3_weeks');
  const walk = parseEventDate({
    productName: 'Woodland Photography Walk'
  }, '2026-12-01');
  assert.equal(walk.date, null);
  assert.equal(walk.rule, null);
});
