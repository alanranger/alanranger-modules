/**
 * For a sample of phantom rows, search Gmail Sent by recipient+since date
 * to see if mail exists under a different Message-ID.
 */
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { ImapFlow } = require('imapflow');

for (const line of readFileSync('.env.vercel.tmp', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!(m[1] in process.env)) process.env[m[1]] = v;
}

const report = JSON.parse(readFileSync('scripts/output/email-gmail-audit-LATEST.json', 'utf8'));
const sample = [];
for (const stage of ['day-minus-1', 'day-minus-7', 'day-plus-7', 'paid-quiet-60']) {
  const rows = report.phantom_rows.filter((r) => r.stage_key === stage);
  sample.push(...rows.slice(-5));
}

const client = new ImapFlow({
  host: 'imap.gmail.com', port: 993, secure: true,
  auth: { user: process.env.ORPHANED_EMAIL_FROM, pass: process.env.ORPHANED_EMAIL_PASSWORD },
  logger: false,
});
await client.connect();
await client.mailboxOpen('[Gmail]/Sent Mail');

const results = [];
for (const row of sample) {
  const since = new Date(String(row.sent_at).slice(0, 10));
  const before = new Date(since.getTime() + 3 * 86400000);
  const uids = [...await client.search({ since, before, to: row.email }, { uid: true })];
  let subjects = [];
  if (uids.length) {
    for await (const msg of client.fetch({ uid: uids.slice(0, 10) }, { envelope: true, uid: true })) {
      subjects.push({
        mid: msg.envelope?.messageId || null,
        subject: msg.envelope?.subject || null,
        date: msg.envelope?.date || null,
      });
    }
  }
  results.push({
    stage_key: row.stage_key,
    email: row.email,
    sent_at: row.sent_at,
    db_mid: row.message_id,
    db_subject: row.subject,
    sent_hits: uids.length,
    subjects,
  });
  console.log(row.stage_key, row.email, 'hits', uids.length);
}

await client.logout();
writeFileSync('scripts/output/email-gmail-phantom-sample.json', JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
