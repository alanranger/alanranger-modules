/**
 * Distinct active-day count for the Foundation badge gate.
 * Counts login / module / exam days from trial (or signup) start with no 14-day cap.
 */
const { countDistinctActiveDays } = require("./academy-longevity-stats");

const GATE_ACTIVITY_TYPES = ["login", "member_login", "module_open", "exam_start", "exam_submit"];
const PAGE_SIZE = 1000;

async function fetchGateActiveDays(supabase, memberId, trialStartAt) {
  if (!trialStartAt) return { activeDays: 0, engagementDegraded: true };
  const start = new Date(trialStartAt);
  if (Number.isNaN(start.getTime())) return { activeDays: 0, engagementDegraded: true };
  const rows = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("academy_events")
      .select("created_at")
      .eq("member_id", memberId)
      .in("event_type", GATE_ACTIVITY_TYPES)
      .gte("created_at", start.toISOString())
      .order("created_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return { activeDays: countDistinctActiveDays(rows), engagementDegraded: false };
}

/** @deprecated Use fetchGateActiveDays — name kept for email/admin callers. */
const fetchFirst14ActiveDays = fetchGateActiveDays;

module.exports = {
  GATE_ACTIVITY_TYPES,
  fetchGateActiveDays,
  fetchFirst14ActiveDays,
};
