const fs=require("fs");
const {createClient}=require("@supabase/supabase-js");
function load(f,o){if(!fs.existsSync(f))return; for(const line of fs.readFileSync(f,"utf8").split(/\r?\n/)){const m=line.match(/^([A-Za-z0-9_]+)=(.*)$/); if(!m)continue; let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); if(o||!(m[1] in process.env)) process.env[m[1]]=v;}}
load(".env.vercel.tmp",false); load(".env.local",true);
const sb=createClient(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
(async()=>{
  const planned=JSON.parse(fs.readFileSync("scripts/output/catchup-recipients.json","utf8"));
  const {data:sent}=await sb.from("academy_email_events").select("member_id,email,event_detail,stage_key")
    .like("event_detail","catchup_2026-08-30%").eq("status","sent").eq("delivery_status","gmail_verified");
  const byMember=new Map();
  for (const r of sent||[]) byMember.set(r.member_id, r);
  const missing=planned.filter(p=>!byMember.has(p.member_id));
  const remOk=(sent||[]).filter(r=>r.event_detail==="catchup_2026-08-30_remaining_stripe_ok");
  const bad=(sent||[]).filter(r=>r.event_detail==="catchup_2026-08-30_gmail_verified");
  const qa=(sent||[]).filter(r=>String(r.event_detail).includes("qa_stripe"));
  console.log(JSON.stringify({
    planned: planned.length,
    unique_members_with_any_catchup: byMember.size,
    still_missing_from_original_plan: missing.length,
    missing_emails: missing.map(m=>m.email),
    remaining_stripe_ok: remOk.length,
    original_bad_cta_batch: bad.length,
    qa_events: qa.length
  },null,2));
})().catch(e=>{console.error(e);process.exit(1);});
