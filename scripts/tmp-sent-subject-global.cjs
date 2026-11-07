const fs = require("fs");
function load(f,o){if(!fs.existsSync(f))return; for(const line of fs.readFileSync(f,"utf8").split(/\r?\n/)){const m=line.match(/^([A-Za-z0-9_]+)=(.*)$/); if(!m)continue; let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); if(o||!(m[1] in process.env)) process.env[m[1]]=v;}}
load(".env.vercel.tmp",false); load(".env.local",true);
const { ImapFlow } = require("imapflow");
const user = process.env.ORPHANED_EMAIL_FROM || process.env.EMAIL_FROM;
const pass = process.env.ORPHANED_EMAIL_PASSWORD || process.env.EMAIL_PASSWORD;

(async () => {
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  await client.mailboxOpen("[Gmail]/Sent Mail");

  for (const subj of ["REWIND20", "Quick fix", "£20", "trial ends", "SAVE20", "Duvarsy", "Boorman", "quiet"]) {
    const uids = [...(await client.search({ subject: subj }, { uid: true }) || [])];
    console.log("SENT subject", JSON.stringify(subj), "total", uids.length);
    const slice = uids.slice(-3);
    for await (const msg of client.fetch(slice.length ? { uid: slice } : { uid: [] }, { envelope: true })) {
      console.log(" ", msg.envelope.date?.toISOString(), msg.envelope.subject, (msg.envelope.to||[]).map(a=>a.address).join(","));
    }
  }

  // Last 20 sent by UID descending
  const lock = client.mailbox;
  const exists = lock.exists;
  const start = Math.max(1, exists - 19);
  console.log("\nLast 20 by seq", start, "..", exists);
  for await (const msg of client.fetch(`${start}:${exists}`, { envelope: true, uid: true })) {
    console.log(msg.envelope.date?.toISOString(), "|", msg.envelope.subject, "|", (msg.envelope.to||[]).map(a=>a.address).join(","));
  }

  await client.logout();
})().catch((e)=>{console.error(e); process.exit(1);});
