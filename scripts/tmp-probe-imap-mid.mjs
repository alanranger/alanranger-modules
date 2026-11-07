import { readFileSync } from 'fs';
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

const client = new ImapFlow({
  host: 'imap.gmail.com',
  port: 993,
  secure: true,
  auth: { user: process.env.ORPHANED_EMAIL_FROM, pass: process.env.ORPHANED_EMAIL_PASSWORD },
  logger: false,
});
await client.connect();
await client.mailboxOpen('[Gmail]/Sent Mail');
const uids = [...await client.search({ since: new Date('2026-08-29') }, { uid: true })];
const sample = uids.slice(-5);
console.log('sample uids', sample);

let n = 0;
for await (const msg of client.fetch({ uid: sample }, {
  envelope: true,
  headers: ['message-id'],
  source: true,
  uid: true,
})) {
  n += 1;
  const hdr = Buffer.isBuffer(msg.headers) ? msg.headers.toString('utf8') : String(msg.headers || '');
  const src = msg.source?.toString?.('utf8') || '';
  console.log(JSON.stringify({
    uid: msg.uid,
    envMid: msg.envelope?.messageId || null,
    hdrMid: (hdr.match(/^message-id:\s*(.+)$/im) || [])[1] || null,
    srcMid: (src.match(/^Message-ID:\s*(.+)$/im) || [])[1] || null,
    subject: msg.envelope?.subject || null,
    to: (msg.envelope?.to || []).map((t) => `${t.mailbox}@${t.host}`),
  }));
}
console.log('fetched count', n);
await client.logout();
