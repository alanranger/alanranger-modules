const fs=require("fs");
function load(f,o){if(!fs.existsSync(f))return; for(const line of fs.readFileSync(f,"utf8").split(/\r?\n/)){const m=line.match(/^([A-Za-z0-9_]+)=(.*)$/); if(!m)continue; let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); if(o||!(m[1] in process.env)) process.env[m[1]]=v;}}
load(".env.vercel.tmp",false); load(".env.local",true);
const {confirmMessageIdInSent}=require("../lib/gmailSentVerify");
const r=require("./output/cta-fix-send-results-LATEST.json");
(async()=>{
  const samples=r.results.slice(0,5);
  let found=0, missing=0;
  for (const s of samples) {
    const g=await confirmMessageIdInSent(s.messageId);
    console.log(s.email, g.found, g.error||"");
    if (g.found) found++; else missing++;
  }
  console.log({found, missing, checked: samples.length});
})().catch(e=>{console.error(e); process.exit(1);});
