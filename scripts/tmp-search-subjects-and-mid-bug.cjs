const fs = require("fs");
function load(f,o){if(!fs.existsSync(f))return; for(const line of fs.readFileSync(f,"utf8").split(/\r?\n/)){const m=line.match(/^([A-Za-z0-9_]+)=(.*)$/); if(!m)continue; let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); if(o||!(m[1] in process.env)) process.env[m[1]]=v;}}
load(".env.vercel.tmp",false); load(".env.local",true);
const { ImapFlow } = require("imapflow");
const user = process.env.ORPHANED_EMAIL_FROM || process.env.EMAIL_FROM;
const pass = process.env.ORPHANED_EMAIL_PASSWORD || process.env.EMAIL_PASSWORD;

(async () => {
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  await client.mailboxOpen("[Gmail]/All Mail");
  const since = new Date("2026-08-30T00:00:00.000Z");
  // Subject searches
  for (const subj of ["REWIND", "Quick fix", "trial", "Academy", "SAVE20", "quiet", "pick up where"]) {
    try {
      const uids = [...(await client.search({ since, subject: subj }, { uid: true }) || [])];
      console.log("subject~", JSON.stringify(subj), "count", uids.length);
      const slice = uids.slice(-5);
      if (slice.length) {
        for await (const msg of client.fetch({ uid: slice }, { envelope: true })) {
          console.log(" ", msg.envelope.date?.toISOString(), msg.envelope.subject, "to", (msg.envelope.to||[]).map(a=>a.address).join(","));
        }
      }
    } catch (e) {
      console.log("subject search fail", subj, e.message);
    }
  }

  // Simulate header message-id search for a known MISSING mid - does Gmail return false hits?
  const fake = "<8cdbdeee-4d3a-08a5-9b7b-8139f08691b2@alanranger.com>";
  for (const raw of [fake, fake.replace(/^<|>$/g,"")]) {
    try {
      const hit = await client.search({ header: { "message-id": raw } }, { uid: true });
      const arr = hit ? [...hit] : [];
      console.log("header mid search", raw.slice(0,40), "hits", arr.length);
    } catch (e) {
      console.log("header search err", e.message);
    }
  }

  // Known good Ranju mid
  const good = "<4f83fe4a-220d-ead2-c4a0-09c82cd2a715@alanranger.com>";
  const hit2 = await client.search({ header: { "message-id": good } }, { uid: true });
  console.log("ranju header hits", hit2 ? [...hit2].length : 0);

  await client.logout();
})().catch((e)=>{console.error(e); process.exit(1);});
