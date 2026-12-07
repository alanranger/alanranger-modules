/** Sentence splitting and colour-test link helpers for critique result text. */

const siteUrls = require('../site-urls.js');

const COLOUR_TEST_PATH = siteUrls.PATHS.COLOUR_TEST;
const COLOUR_TEST_URL = siteUrls.COLOUR_TEST_URL;
const COLOUR_TEST_LINK_TEXT = 'free online colour test';

const ABBREV_END = /\b(?:e\.g|i\.e|etc|approx|vs|Mr|Mrs|Ms|Dr|Prof)\.$/i;

function colourTestUrlRe() {
  const pathEsc = COLOUR_TEST_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const originEsc = String(siteUrls.SITE_ORIGIN).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?:https?:\\/\\/(?:www\\.)?alanranger\\.com${pathEsc}|${originEsc}${pathEsc})\\/?`,
  'gi'
  );
}

function tokenAt(text, idx) {
  let a = idx;
  while (a > 0 && !/\s/.test(text[a - 1])) a -= 1;
  let b = idx;
  while (b < text.length - 1 && !/\s/.test(text[b + 1])) b += 1;
  return text.slice(a, b + 1);
}

function inUrlOrDomain(text, dotIdx) {
  if (text[dotIdx] !== '.') return false;
  // A dot followed by whitespace ends the URL; only in-token dots are protected.
  if (dotIdx + 1 < text.length && /\s/.test(text[dotIdx + 1])) return false;
  const token = tokenAt(text, dotIdx);
  if (/^https?:\/\//i.test(token) || /^www\./i.test(token)) return true;
  return /^[a-z0-9][-a-z0-9.]*\.[a-z]{2,}/i.test(token);
}

const SENTENCE_PREFIX = /^(?:e\.g\.|i\.e\.|etc\.|approx\.)/i;

function startsNewSentence(text, fromIdx) {
  let j = fromIdx;
  while (j < text.length && text[j] === ' ') j += 1;
  if (j >= text.length) return true;
  if (/[A-Z]/.test(text[j])) return true;
  if (/^\d+\)/.test(text.slice(j))) return true;
  if (SENTENCE_PREFIX.test(text.slice(j))) return true;
  return false;
}

function isAbbreviationEnd(text, punctIdx) {
  const slice = text.slice(Math.max(0, punctIdx - 6), punctIdx + 1);
  return ABBREV_END.test(slice);
}

function isSentenceBoundary(text, punctIdx) {
  const ch = text[punctIdx];
  if (ch !== '.' && ch !== '!' && ch !== '?') return false;
  if (ch === '.' && inUrlOrDomain(text, punctIdx)) return false;
  if (ch === '.' && punctIdx > 0 && punctIdx < text.length - 1
    && /\d/.test(text[punctIdx - 1]) && /\d/.test(text[punctIdx + 1])) {
    return false;
  }
  if (ch === '.' && isAbbreviationEnd(text, punctIdx)) return false;

  return startsNewSentence(text, punctIdx + 1);
}

function splitSentences(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const pieces = [];
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    if (!isSentenceBoundary(raw, i)) continue;
    let end = i + 1;
    while (end < raw.length && raw[end] === ' ') end += 1;
    const chunk = raw.slice(start, end).trim();
    if (chunk) pieces.push(chunk);
    start = end;
    i = end - 1;
  }
  const tail = raw.slice(start).trim();
  if (tail) pieces.push(tail);
  if (!pieces.length) return [raw];

  const norm = (s) => String(s).replace(/\s+/g, '').toLowerCase();
  const joined = norm(pieces.join(''));
  if (joined.length < norm(raw).length) return [raw];
  return pieces;
}

function splitNumberedPoints(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const parts = raw.split(/\s+(?=\d+\)\s)/).map((s) => s.trim()).filter(Boolean);
  return parts.length > 1 ? parts : [raw];
}

function bulletsFromBody(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  let parts = splitSentences(raw);
  if (parts.length === 1) {
    const numbered = splitNumberedPoints(raw);
    if (numbered.length > 1) parts = numbered;
  }
  return parts.length ? parts : [raw];
}

function firstSentenceHeadline(text, maxLen = 140) {
  const first = splitSentences(String(text || '').trim())[0] || String(text || '').trim();
  return first.slice(0, maxLen);
}

function stripColourTestUrls(text) {
  return String(text || '').replace(colourTestUrlRe(), COLOUR_TEST_LINK_TEXT);
}

function segmentsWithColourTestLink(text) {
  const s = String(text || '');
  const re = colourTestUrlRe();
  const segments = [];
  let last = 0;
  let m;
  re.lastIndex = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) segments.push({ type: 'text', value: s.slice(last, m.index) });
    segments.push({ type: 'link', value: COLOUR_TEST_LINK_TEXT, href: COLOUR_TEST_URL });
    last = m.index + m[0].length;
  }
  if (last < s.length) segments.push({ type: 'text', value: s.slice(last) });
  if (!segments.length) segments.push({ type: 'text', value: s });
  return segments;
}

module.exports = {
  COLOUR_TEST_PATH,
  COLOUR_TEST_URL,
  COLOUR_TEST_LINK_TEXT,
  splitSentences,
  splitNumberedPoints,
  bulletsFromBody,
  firstSentenceHeadline,
  stripColourTestUrls,
  segmentsWithColourTestLink
};