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

const sb = createClient(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

function addLondonDays(dateKey, n) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d, 12, 0, 0) + n * 86400000;
  return londonDateKey(ms);
}
function daysBetweenKeys(a, b) {
  const pa = a.split("-").map(Number);
  const pb = b.split("-").map(Number);
  const ma = Date.UTC(pa[0], pa[1] - 1, pa[2], 12);
  const mb = Date.UTC(pb[0], pb[1] - 1, pb[2], 12);
  return Math.round((mb - ma) / 86400000);
}

(async () => {
  const todayKey = londonDateKey(Date.now());
  const windowKeys = [];
  for (let i = 1; i <= 7; i++) windowKeys.push(addLondonDays(todayKey, i));

  const { data: trials, error } = await sb
    .from("academy_trial_history")
    .select("member_id, trial_start_at, trial_end_at, converted_at, reengagement_send_count, reengagement_opted_out");
  if (error) throw error;

  const { data: ms } = await sb.from("ms_members_cache").select("member_id, email, name, plan_summary");
  const msBy = Object.fromEntries((ms || []).map((m) => [m.member_id, m]));

  const { data: verified } = await sb
    .from("academy_email_events")
    .select("member_id, stage_key")
    .eq("status", "sent")
    .eq("delivery_status", "gmail_verified")
    .eq("dry_run", false);
  const verifiedSet = new Set((verified || []).map((v) => v.member_id + "|" + v.stage_key));

  // also load winback exhausted if column exists via events stage day-plus-90 verified count>=1 and count>=4
  const due = [];

  for (const t of trials || []) {
    if (t.converted_at) continue;
    if (t.reengagement_opted_out) continue;
    const m = msBy[t.member_id];
    if (!m || !m.email) continue;
    const planName = JSON.stringify(m.plan_summary || {}).toLowerCase();
    if ((/annual/.test(planName) || /monthly/.test(planName)) && !/trial/.test(planName)) continue;

    const endKey = t.trial_end_at ? londonDateKey(new Date(t.trial_end_at).getTime()) : null;
    if (!endKey) continue;

    for (const dayKey of windowKeys) {
      const daysUntil = daysBetweenKeys(dayKey, endKey);
      const timerStages = [
        { stage: "day-minus-7", match: daysUntil === 7 },
        { stage: "day-minus-1", match: daysUntil === 1 },
        { stage: "day-plus-7", match: daysUntil === -7 },
      ];
      for (const s of timerStages) {
        if (!s.match) continue;
        if (verifiedSet.has(t.member_id + "|" + s.stage)) continue;
        due.push({ dayKey, stage: s.stage, email: m.email, name: m.name, trial_end: endKey, member_id: t.member_id });
      }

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
        due.push({
          dayKey, stage: r.stage, email: m.email, name: m.name, trial_end: endKey,
          member_id: t.member_id, daysSince, count,
        });
      }
    }
  }

  const seen = new Set();
  const deduped = [];
  for (const row of due.sort((a, b) => a.dayKey.localeCompare(b.dayKey) || a.stage.localeCompare(b.stage))) {
    const k = row.member_id + "|" + row.stage;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(row);
  }

  const byStage = {};
  const byDay = {};
  for (const r of deduped) {
    byStage[r.stage] = (byStage[r.stage] || 0) + 1;
    byDay[r.dayKey] = (byDay[r.dayKey] || 0) + 1;
  }

  // timer-only (what Alan's screenshot mostly shows)
  const timer = deduped.filter((r) => ["day-minus-7","day-minus-1","day-plus-7"].includes(r.stage));
  const timerByStage = {};
  for (const r of timer) timerByStage[r.stage] = (timerByStage[r.stage] || 0) + 1;

  console.log(JSON.stringify({
    todayLondon: todayKey,
    window: windowKeys[0] + " .. " + windowKeys[6],
    totalIncludingRewind: deduped.length,
    byStage,
    byDay,
    timerOnlyTotal: timer.length,
    timerByStage,
    timerRows: timer,
    rewindRows: deduped.filter((r) => !["day-minus-7","day-minus-1","day-plus-7"].includes(r.stage)),
  }, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
