import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mockCritique } = require('../lib/photo-critique/schema.js');
const {
  skipFollowup,
  buildFirstHtml,
  buildReeditHtml,
  firstText
} = require('../lib/photo-critique/followup-mail.js');
const { critiqueResultUrl } = require('../lib/site-urls.js');

const json = mockCritique({ intention: 'the quiet of early light', genre: 'Landscape', route: 'A' });
const parentId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('skip harness, playwright, admin and batch — not demo members', () => {
  assert.equal(skipFollowup('pw-q1', 'mike@example.com', 'member'), true);
  assert.equal(skipFollowup('demo_abc', 'a@critique-demo.test', 'member'), true);
  assert.equal(skipFollowup('demo_abc', 'info+smtp-e2e@alanranger.com', 'member'), true);
  assert.equal(skipFollowup('mem_1', 'info@alanranger.com', 'member'), true);
  assert.equal(skipFollowup('mem_1', 'x@y.com', 'rules_test'), true);
  assert.equal(skipFollowup('demo_abc', 'mike@example.com', 'member'), false);
  assert.equal(skipFollowup('mem_1', 'info+followup@alanranger.com', 'member'), false);
  assert.equal(skipFollowup('demo_abc', 'info+email-proof@alanranger.com', 'member'), false);
});

test('email 1 html has six sections, biggest win, re-edit parent link', () => {
  const model = {
    subject: 'Your critique: Landscape study',
    title: 'Landscape study',
    date: '27 Dec 2026',
    intention: 'the quiet of early light',
    json,
    area: 'Attention & structure',
    mainIssue: json.step4.headline,
    edits: json.edits,
    thumbUrl: 'https://example.com/thumb.jpg',
    resultHref: 'https://alanranger-modules.vercel.app/api/photo-critique/email-link?t=el.reedit',
    reeditHref: 'https://alanranger-modules.vercel.app/api/photo-critique/email-link?t=el.reedit',
    counters: '2 re-edits left for this photo · until 26 Jan 2027'
  };
  const html = buildFirstHtml(model);
  assert.match(html, /Your critique: Landscape study/);
  assert.match(html, /Judged against your intention/);
  assert.match(html, /the quiet of early light/);
  assert.match(html, /Main issue/);
  assert.match(html, /Attention &amp; structure/);
  assert.match(html, /Try these, in order/);
  assert.match(html, /biggest win/);
  assert.match(html, /Upload my re-edit/);
  assert.match(html, /Open the full critique/);
  assert.match(html, /\/api\/photo-critique\/email-link\?t=/);
  assert.match(html, /#14171c/);
  assert.match(html, /v:roundrect/);
  assert.match(html, /max-width:720px/);
  assert.match(html, /width="720"/);
  assert.match(html, /font-size:16px/);
  assert.match(html, /width:320px/);
  assert.doesNotMatch(html, /font-size:1[12]px/);
  assert.doesNotMatch(html, /alanranger-modules\.vercel\.app\/brand/);
  assert.match(html, /talk it through with Alan/);
  assert.doesNotMatch(html, /£|upgrade|pack|trial/i);
  const text = firstText(model);
  assert.match(text, /Upload my re-edit:/);
  assert.match(text, /email-link\?t=/);
});

test('email 1 hides re-edit when none left', () => {
  const html = buildFirstHtml({
    subject: 'Your critique: Landscape study',
    title: 'Landscape study',
    date: '27 Dec 2026',
    intention: 'mood',
    json,
    area: 'Attention & structure',
    mainIssue: json.step4.headline,
    edits: json.edits.slice(0, 2),
    thumbUrl: null,
    resultHref: critiqueResultUrl(parentId),
    reeditHref: '',
    counters: 'No re-edits left for this photo · until 26 Jan 2027'
  });
  assert.doesNotMatch(html, /Upload my re-edit/);
  assert.match(html, /Open the full critique/);
});

test('email 2 html has before/after, improved, still worth trying', () => {
  const html = buildReeditHtml({
    subject: 'Your re-edit: what changed',
    title: 'Landscape study',
    date: '27 Dec 2026',
    improved: 'The brightest distraction is less dominant than before.',
    still: ['The subject could still carry a touch more separation.'],
    thumbUrl: 'https://example.com/after.jpg',
    parentThumbUrl: 'https://example.com/before.jpg',
    resultHref: critiqueResultUrl('child-id'),
    anotherHref: 'https://alanranger-modules.vercel.app/api/photo-critique/email-link?t=el.home',
    counters: '1 re-edit left for this photo · until 26 Jan 2027'
  });
  assert.match(html, /Your re-edit: what changed/);
  assert.match(html, /What improved/);
  assert.match(html, /#14171c/);
  assert.match(html, /v:roundrect/);
  assert.match(html, /max-width:720px/);
  assert.match(html, /width="720"/);
  assert.match(html, /font-size:16px/);
  assert.match(html, /width:320px/);
  assert.doesNotMatch(html, /font-size:1[12]px/);
  assert.match(html, /Still worth trying/);
  assert.match(html, /Open the full comparison/);
  assert.match(html, /Critique another photo/);
  assert.match(html, /alt="Before"/);
  assert.match(html, /alt="After"/);
});

test('email 2 hides another-photo when none left', () => {
  const html = buildReeditHtml({
    subject: 'Your re-edit: what changed',
    title: 'Landscape study',
    date: '27 Dec 2026',
    improved: 'Quieter edge.',
    still: [],
    thumbUrl: null,
    parentThumbUrl: null,
    resultHref: critiqueResultUrl('child-id'),
    anotherHref: '',
    counters: 'No critiques left · stay readable until 26 Jan 2027'
  });
  assert.doesNotMatch(html, /Critique another photo/);
  assert.match(html, /stay readable until/);
});
