/**
 * First-14-day active-day count used by dashboard badge gates and emails.
 */
const WINDOW_DAYS = 14;
const DAY_MS = 86400000;
const GATE_ACTIVITY_TYPES = ["login", "member_login", "module_open", "exam_start", "exam_submit"];

async function fetchFirst14ActiveDays(supabase, memberId, trialStartAt) {
  if (!trialStartAt) return { activeDays: 0, engagementDegraded: true };
  const start = new Date(trialStartAt);
  if (Number.isNaN(start.getTime())) return { activeDays: 0, engagementDegraded: true };
  const end = new Date(start.getTime() + WINDOW_DAYS * DAY_MS);
  const { data } = await supabase
    .from("academy_events")
    .select("created_at")
    .eq("member_id", memberId)
    .in("event_type", GATE_ACTIVITY_TYPES)
    .gte("created_at", start.toISOString())
    .lt("created_at", end.toISOString());
  const days = new Set();
  (data || []).forEach((row) => {
    if (row.created_at) days.add(row.created_at.slice(0, 10));
  });
  return { activeDays: days.size, engagementDegraded: false };
}

module.exports = {
  WINDOW_DAYS,
  GATE_ACTIVITY_TYPES,
  fetchFirst14ActiveDays,
};
