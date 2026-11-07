/**
 * Audit claimed academy_email_events (status=sent) against Gmail Sent by Message-ID.
 * Loads events from scripts/output/claimed-sent-events.json (exported via SQL).
 * Read-only — does not update the DB.
 */
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { ImapFlow } = require('imapflow');

for (const line of readFileSync('.env.vercel.tmp', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z0_9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  if (!(m[1] in process.env)) process.env[m[1]] = v.replace(/\\n/g, '\n');
}

const user = process.env.ORPHANED_EMAIL_FROM;
const pass = process.env.ORPHANED_EMAIL_PASSWORD;
if (!user || !pass) {
  console.error('missing ORPHANED_EMAIL_FROM/PASSWORD');
  process.exit(1);
}

const events = JSON.parse(readFileSync('scripts/output/claimed-sent-events.json', 'utf8'));
console.log('claimed sent rows:', events.length);

function normMid(value) {
  const s = String(value || '').trim().toLowerCase();
  if (!s) return '';
  return s.replace(/^<|>$/g, '');
}

async function loadSentMessageIdSet(client, sinceIso) {
  const since = new Date(sinceIso);
  const uids = await client.search({ since }, { uid: true });
  const set = new Set();
  const list = [...(uids || [])];
  console.log('Sent messages since', sinceIso, ':', list.length);
  const CHUNK = 250;
  let yielded = 0;
  for (let i = 0; i < list.length; i += CHUNK) {
    const slice = list.slice(i, i + CHUNK);
    for await (const msg of client.fetch({ uid: slice }, { envelope: true, uid: true })) {
      yielded += 1;
      const mid = normMid(msg.envelope?.messageId);
      if (mid) set.add(mid);
    }
    console.log(`  fetched ${Math.min(i + CHUNK, list.length)}/${list.length} (yielded ${yielded}, ids ${set.size})`);
  }
  return set;
}

async function audit() {
  const earliest = events.reduce((min, e) => (!min || e.sent_at < min ? e.sent_at : min), null);
  const sinceIso = earliest ? String(earliest).slice(0, 10) : '2026-01-01';

  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: false,
  });
  await client.connect();
  try {
    await client.mailboxOpen('[Gmail]/Sent Mail');
  } catch {
    await client.mailboxOpen('Sent');
  }

  const sentIds = await loadSentMessageIdSet(client, sinceIso);
  console.log('unique Message-IDs in Sent:', sentIds.size);
  await client.logout();

  const verified = [];
  const phantom = [];
  const noId = [];

  for (const ev of events) {
    const mid = normMid(ev.message_id);
    if (!mid) {
      noId.push(ev);
      continue;
    }
    if (sentIds.has(mid)) verified.push(ev);
    else phantom.push(ev);
  }

  const byStage = (rows) => {
    const m = {};
    for (const r of rows) m[r.stage_key] = (m[r.stage_key] || 0) + 1;
    return m;
  };

  const report = {
    audited_at: new Date().toISOString(),
    claimed_sent: events.length,
    gmail_verified: verified.length,
    phantom_not_in_sent: phantom.length,
    missing_message_id: noId.length,
    verified_by_stage: byStage(verified),
    phantom_by_stage: byStage(phantom),
    phantom_ids: phantom.map((p) => p.id),
    verified_ids: verified.map((p) => p.id),
    phantom_rows: phantom.map((p) => ({
      id: p.id,
      stage_key: p.stage_key,
      email: p.email,
      sent_at: p.sent_at,
      message_id: p.message_id,
      subject: p.subject,
    })),
  };

  writeFileSync('scripts/output/email-gmail-audit-LATEST.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    claimed_sent: report.claimed_sent,
    gmail_verified: report.gmail_verified,
    phantom_not_in_sent: report.phantom_not_in_sent,
    missing_message_id: report.missing_message_id,
    verified_by_stage: report.verified_by_stage,
    phantom_by_stage: report.phantom_by_stage,
  }, null, 2));
}

await audit();
