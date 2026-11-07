const fs = require("fs");
const { createClient } = require("@supabase/supabase-js");
const { londonDateKey } = require("../lib/london-trial-days");

function load(f, o) {
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (o || !(m[1] in process.env)) process.env[m[1]] = v;
  }
}
load(".env.vercel.tmp", false);
load(".env.local", true);
const sb = createClient(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

function addLondonDays(dateKey, n) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return londonDateKey(Date.UTC(y, m - 1, d, 12) + n * 86400000);
}
function daysBetweenKeys(a, b) {
  const pa = a.split("-").map(Number);
  const pb = b.split("-").map(Number);
  return Math.round((Date.UTC(pb[0], pb[1]-1, pb[2], 12) - Date.UTC(pa[0], pa[1]-1, pa[2], 12)) / 86400000);
}

(async () => {
  const todayKey = londonDateKey(Date.now());
  const windowKeys = [];
  for (let i = 1; i <= 7; i++) windowKeys.push(addLondonDays(todayKey, i));

  const { data: trials } = await sb.from("academy_trial_history").select("member_id, trial_end_at, converted_at, reengagement_send_count, reengagement_opted_out");
  const { data: ms } = await sb.from("ms_members_cache").select("member_id, email, name, plan_summary");
  const msBy = Object.fromEntries((ms || []).map((m) => [m.member_id, m]));
  const { data: verified } = await sb.from("academy_email_events").select("member_id, stage_key").eq("status","sent").eq("delivery_status","gmail_verified").eq("dry_run", false);
  const verifiedSet = new Set((verified || []).map((v) => v.member_id + "|" + v.stage_key));

  const rewindMembers = [];
  const seen = new Set();
  for (const t of trials || []) {
    if (t.converted_at || t.reengagement_opted_out) continue;
    const m = msBy[t.member_id];
    if (!m?.email) continue;
    const planName = JSON.stringify(m.plan_summary || {}).toLowerCase();
    if ((/annual/.test(planName) || /monthly/.test(planName)) && !/trial/.test(planName)) continue;
    const endKey = t.trial_end_at ? londonDateKey(new Date(t.trial_end_at).getTime()) : null;
    if (!endKey) continue;
    for (const dayKey of windowKeys) {
      const daysUntil = daysBetweenKeys(dayKey, endKey);
      const daysSince = -daysUntil;
      const count = Number(t.reengagement_send_count || 0);
      const rewind = [
        { stage: "day-plus-20", min: 20, max: 40, needCount: 0 },
        { stage: "day-plus-30", min: 30, max: 55, needCount: 1 },
        { stage: "day-plus-60", min: 60, max: 89, needCount: 2 },
        { stage: "day-plus-90", min: 90, max: 180, needCount: 3 },
      ];
      for (const r of rewind) {
        if (daysSince < r.min || daysSince > r.max) continue;
        if (count !== r.needCount) continue;
        if (verifiedSet.has(t.member_id + "|" + r.stage)) continue;
        const k = t.member_id + "|" + r.stage;
        if (seen.has(k)) continue;
        seen.add(k);
        rewindMembers.push({ member_id: t.member_id, email: m.email, name: m.name, due_stage: r.stage, due_day: dayKey, daysSince, count });
      }
    }
  }

  const ids = rewindMembers.map((r) => r.member_id);
  const start = "2026-08-29T23:00:00.000Z";
  const end = "2026-08-30T23:00:00.000Z";
  const { data: todayEvents } = await sb
    .from("academy_email_events")
    .select("member_id, email, stage_key, event_detail, status, delivery_status, created_at, subject")
    .in("member_id", ids)
    .gte("created_at", start)
    .lt("created_at", end)
    .eq("status", "sent")
    .eq("delivery_status", "gmail_verified")
    .eq("dry_run", false)
    .order("created_at", { ascending: true });

  const byMember = new Map();
  for (const e of todayEvents || []) {
    if (!byMember.has(e.member_id)) byMember.set(e.member_id, []);
    byMember.get(e.member_id).push(e);
  }

  const gotToday = rewindMembers.filter((r) => byMember.has(r.member_id));
  const noneToday = rewindMembers.filter((r) => !byMember.has(r.member_id));

  const detailKinds = {};
  for (const e of todayEvents || []) {
    const k = e.event_detail || e.stage_key;
    detailKinds[k] = (detailKinds[k] || 0) + 1;
  }

  console.log(JSON.stringify({
    rewind_due_next_7: rewindMembers.length,
    got_any_gmail_verified_today: gotToday.length,
    none_today: noneToday.length,
    today_event_kinds: detailKinds,
    gotToday: gotToday.map((r) => ({
      email: r.email,
      due_stage: r.due_stage,
      due_day: r.due_day,
      today: byMember.get(r.member_id).map((e) => ({ stage: e.stage_key, detail: e.event_detail })),
    })),
    noneTodayEmails: noneToday.map((r) => r.email + " (" + r.due_stage + " " + r.due_day + ")"),
  }, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
