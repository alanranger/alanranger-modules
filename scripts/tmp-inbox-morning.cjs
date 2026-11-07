const fs = require("fs");
function load(f,o){if(!fs.existsSync(f))return; for(const line of fs.readFileSync(f,"utf8").split(/\r?\n/)){const m=line.match(/^([A-Za-z0-9_]+)=(.*)$/); if(!m)continue; let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); if(o||!(m[1] in process.env)) process.env[m[1]]=v;}}
load(".env.vercel.tmp",false); load(".env.local",true);
const { ImapFlow } = require("imapflow");
const user = process.env.ORPHANED_EMAIL_FROM || process.env.EMAIL_FROM;
const pass = process.env.ORPHANED_EMAIL_PASSWORD || process.env.EMAIL_PASSWORD;
(async () => {
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  await client.mailboxOpen("INBOX");
  const since = new Date("2026-08-31T07:00:00Z");
  const uids = [...(await client.search({ since }, { uid: true }) || [])];
  console.log("INBOX since morning", uids.length);
  if (uids.length) {
    for await (const msg of client.fetch({ uid: uids }, { envelope: true })) {
      console.log(msg.envelope.date?.toISOString(), msg.envelope.subject, "from", (msg.envelope.from||[]).map(a=>a.address).join(","));
    }
  }
  await client.logout();
})().catch(e=>{console.error(e);process.exit(1);});
