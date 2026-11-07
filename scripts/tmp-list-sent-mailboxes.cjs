const fs = require("fs");
function load(f,o){if(!fs.existsSync(f))return; for(const line of fs.readFileSync(f,"utf8").split(/\r?\n/)){const m=line.match(/^([A-Za-z0-9_]+)=(.*)$/); if(!m)continue; let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); if(o||!(m[1] in process.env)) process.env[m[1]]=v;}}
load(".env.vercel.tmp",false); load(".env.local",true);
const { ImapFlow } = require("imapflow");
const user = process.env.ORPHANED_EMAIL_FROM || process.env.EMAIL_FROM;
const pass = process.env.ORPHANED_EMAIL_PASSWORD || process.env.EMAIL_PASSWORD;
console.log("IMAP user", user);

(async () => {
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  const boxes = await client.list();
  console.log("mailboxes with Sent/sent:");
  for (const b of boxes) {
    if (/sent/i.test(b.path) || /sent/i.test(b.name || "")) console.log(" -", b.path, b.specialUse || "");
  }

  for (const path of ["[Gmail]/Sent Mail", "Sent", "[Gmail]/All Mail"]) {
    try {
      const lock = await client.getMailboxLock(path);
      try {
        const exists = client.mailbox.exists;
        console.log("\nOPEN", path, "exists", exists);
        const since = new Date("2026-08-30T00:00:00.000Z");
        const uids = [...(await client.search({ since }, { uid: true }) || [])];
        console.log("uids since Aug30", uids.length);
        const slice = uids.slice(-30);
        if (slice.length) {
          for await (const msg of client.fetch({ uid: slice }, { envelope: true, uid: true })) {
            const to = (msg.envelope.to || []).map((a) => a.address).join(",");
            const date = msg.envelope.date;
            console.log(date && date.toISOString(), "|", msg.envelope.subject, "| to=", to, "| mid=", msg.envelope.messageId);
          }
        }
      } finally { lock.release(); }
    } catch (e) {
      console.log("FAIL open", path, e.message);
    }
  }
  await client.logout();
})().catch((e)=>{console.error(e); process.exit(1);});
