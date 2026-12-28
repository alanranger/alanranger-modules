/**
 * QUESTION 2026-12-28-booking-emails-academy-line — replay email 1 / 2 / 2b to test inbox.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
for (const name of ['.env.vercel.prod.tmp', '.env.smoke.tmp']) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i < 0 || line.trimStart().startsWith('#')) continue;
    process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
  }
}

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const { ImapFlow } = require('imapflow');
const { lifecycleSmtpIdentity } = require('../lib/lifecycleEmailConfig.js');
const { purgeInviteFully } = require('../lib/photo-critique/demo-invite.js');
const { bookingAcademyTrialUrl } = require('../lib/site-urls.js');

const OUT =
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-28-booking-emails-academy-line';
const TEST_TO = 'info+booking-critique-test@alanranger.com';
const BASE = 'https://alanranger-modules.vercel.app';
const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
const headers = {
  Authorization: `Bearer ${secret}`,
  ...(bypass ? { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'true' } : {})
};

fs.mkdirSync(OUT, { recursive: true });

function api(pathQ) {
  return fetch(`${BASE}${pathQ}`, { headers }).then(async (r) => {
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 400) };
    }
    return { status: r.status, json };
  });
}

async function fetchInboxSince(since) {
  const cfg = lifecycleSmtpIdentity();
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false
  });
  await client.connect();
  await client.mailboxOpen('INBOX');
  const uids = await client.search({ since, to: TEST_TO }, { uid: true });
  const list = uids ? [...uids] : [];
  const hits = [];
  for await (const msg of client.fetch({ uid: list.slice(-20) }, { uid: true, envelope: true, source: true })) {
    const raw = String(msg.source || '');
    const html = raw.includes('<html') ? raw : '';
    hits.push({
      uid: msg.uid,
      date: msg.envelope?.date,
      subject: msg.envelope?.subject || '',
      messageId: msg.envelope?.messageId,
      html: html || raw.slice(0, 8000)
    });
  }
  await client.logout();
  return hits.sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function shotHtml(file, html, widths = [375, 720]) {
  const browser = await chromium.launch();
  for (const w of widths) {
    const page = await browser.newPage({ viewport: { width: w, height: 1000 } });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: path.join(OUT, file.replace('.html', `-${w}.png`)), fullPage: true });
    await page.close();
  }
  await browser.close();
}

function decodeQuoted(raw) {
  if (!raw.includes('=3D') && !raw.includes('=\n')) return raw;
  return raw.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractHtml(raw) {
  const m = raw.match(/<html[\s\S]*<\/html>/i);
  return decodeQuoted(m ? m[0] : raw);
}

function analyseAcademy(html) {
  const zoomPos = html.indexOf('Book a Zoom lesson');
  const academyPos = html.indexOf('Start your free 14-day trial');
  const rulePos = html.indexOf('border-top:1px solid #eceef0');
  const reviewPos = html.indexOf('Leave a Google review');
  return {
    hasAcademy: /2 free critiques every month/.test(html),
    hasSrc: /src=booking-email/.test(html) || /src=3Dbooking-email/.test(html),
    orderOk: zoomPos > -1 && academyPos > zoomPos && rulePos > academyPos && reviewPos > rulePos
  };
}

if (!secret || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.log(JSON.stringify({ error: 'missing_env' }, null, 2));
  process.exit(1);
}

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const { data: state } = await sb.from('critique_booking_state').select('live_enabled').eq('id', 1).maybeSingle();

const catalog = await api('/api/photo-critique/booking-thankyou-poll?catalog=1');
const byNum = Object.fromEntries((catalog.json.orders || []).map((o) => [String(o.orderNumber), o.id]));
const workshopId = byNum['3398'] || '6b2c3dea6133905111028db6';
const courseId = byNum['3403'] || '6b30dfa37451da734343611c';

async function purgeOrderRef(ref) {
  const { data: rows } = await sb.from('critique_demo_invites').select('id').eq('source', 'booking_thankyou_test').eq('source_ref', ref);
  for (const row of rows || []) await purgeInviteFully(sb, row.id);
}

const report = { ts: new Date().toISOString(), live_enabled: Boolean(state?.live_enabled), trialUrl: bookingAcademyTrialUrl(), steps: [] };
const since = new Date(Date.now() - 3 * 60 * 1000);

await purgeOrderRef('3398');
await purgeOrderRef('3403');

report.steps.push({ replay_workshop_3398: await api(`/api/photo-critique/booking-thankyou-poll?replay=${workshopId}`) });

let invite2 = report.steps.at(-1).replay_workshop_3398.json?.invite_id;
if (!invite2) {
  const { data: row } = await sb.from('critique_demo_invites').select('id').eq('source', 'booking_thankyou_test').eq('source_ref', '3398').maybeSingle();
  invite2 = row?.id;
  if (invite2) await sb.from('critique_demo_invites').update({ reminder_sent_at: null }).eq('id', invite2);
}
if (invite2) {
  report.steps.push({ remind_email2_3398: await api(`/api/photo-critique/booking-thankyou-remind?invite_id=${invite2}`) });
}

report.steps.push({ replay_course_3403: await api(`/api/photo-critique/booking-thankyou-poll?replay=${courseId}`) });
let invite2b = report.steps.at(-1).replay_course_3403.json?.invite_id;
if (invite2b) {
  const { data: inv } = await sb.from('critique_demo_invites').select('member_id,account_id').eq('id', invite2b).maybeSingle();
  if (inv?.member_id) {
    await sb.from('critiques').insert({
      member_id: inv.member_id,
      account_id: inv.account_id || null,
      status: 'complete',
      title: 'booking-academy-proof',
      storage_path: 'proof/seed.jpg'
    });
    await sb.from('critique_demo_invites').update({ reminder_sent_at: null }).eq('id', invite2b);
  }
  report.steps.push({ remind_email2b_3403: await api(`/api/photo-critique/booking-thankyou-remind?invite_id=${invite2b}`) });
}

await new Promise((r) => setTimeout(r, 10000));

const inbox = await fetchInboxSince(since);
for (const m of inbox) {
  const safe = (m.subject || 'mail').replace(/[^\w.-]+/g, '_').slice(0, 40);
  const fname = `inbox-${safe}-${m.uid}.html`;
  const html = extractHtml(m.html);
  fs.writeFileSync(path.join(OUT, fname), html);
  if (/Thank you for booking/i.test(m.subject)) await shotHtml(fname, html);
  if (/favourite|Got a favourite/i.test(m.subject)) await shotHtml(fname, html);
  if (/next step/i.test(m.subject)) await shotHtml(fname, html);
}

const thankYou = inbox.find((m) => /Thank you for booking/i.test(m.subject));
const em2 = inbox.find((m) => /favourite|Got a favourite/i.test(m.subject));
const em2b = inbox.find((m) => /next step/i.test(m.subject));

report.received = {
  email1: thankYou ? { subject: thankYou.subject, ...analyseAcademy(extractHtml(thankYou.html)) } : null,
  email2: em2 ? { subject: em2.subject, ...analyseAcademy(extractHtml(em2.html)) } : null,
  email2b: em2b ? { subject: em2b.subject, ...analyseAcademy(extractHtml(em2b.html)) } : null
};

const trialHref = thankYou
  ? (extractHtml(thankYou.html).match(/href="([^"]*src(?:=3D|=)booking-email[^"]*)"/) || [])[1]?.replace(/=3D/g, '=')
  : bookingAcademyTrialUrl();
if (trialHref) {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(trialHref, { waitUntil: 'domcontentloaded', timeout: 45000 });
  report.landing = { clicked: trialHref, final: page.url(), title: await page.title() };
  for (const w of [375, 720]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.screenshot({ path: path.join(OUT, `landing-free-course-${w}.png`), fullPage: false });
  }
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'proof.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));