/**
 * Single source of truth for per-member state used by triggered email stages.
 * Composes existing badge / module libs — do not duplicate gate logic here.
 */

const {
  buildOpenedSet,
  computeGateStatsFromRaw,
  mergeEngagementIntoStats,
  evaluateFullBadge,
  fetchExamPassCountsForMember,
  remainingGapFromGate,
} = require("./admin-gate-stats");
const { computeBadgeGapPhrase } = require("./badge-gap-phrase");
const { fetchFirst14ActiveDays } = require("./academy-first14-active-days");
const { FOUNDATION_MODULE_PATHS } = require("./academy-module-paths");
const { getFoundationModuleMeta } = require("./foundation-module-meta");
const { londonTrialDayNumber } = require("./london-trial-days");

function isPaidPlan(plan = {}) {
  if (plan.is_paid) return true;
  const type = plan.plan_type;
  return type === "annual" || type === "monthly";
}

const DAY_MS = 86400000;
const LOGIN_EVENT_TYPES = ["login", "member_login"];
const ACTIVITY_TYPES = ["login", "member_login", "module_open", "exam_attempt", "practice_pack_open"];
const { DASHBOARD_URL, SITE_ORIGIN } = require("./site-urls");
const UPGRADE_URL = process.env.ACADEMY_UPGRADE_URL || DASHBOARD_URL;
const SITE_BASE = SITE_ORIGIN;

const CERT2_MODULE_IDS = [
  "c2-01-composition-rules",
  "c2-02-framing",
  "c2-03-leading-lines",
  "c2-04-negative-space",
  "c2-05-contrast",
  "c2-06-balance",
  "c2-07-macro",
  "c2-08-landscape",
  "c2-09-product",
  "c2-10-minimalist",
  "c2-11-still-life",
  "c2-12-long-exposure",
  "c2-13-architecture",
  "c2-14-portrait",
  "c2-15-black-white",
];

const BADGE_ORDER = [
  { key: "enrolled", label: "Enrolled" },
  { key: "foundation", label: "Foundation" },
  { key: "practitioner", label: "Practitioner" },
  { key: "certified", label: "Certified" },
  { key: "graduate", label: "Graduate" },
  { key: "master", label: "Master" },
];

function pathToTitle(path) {
  if (!path) return "your next module";
  const slug = String(path).split("/").pop() || path;
  return slug
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function findNextUnopenedModule(openedSet) {
  for (const path of FOUNDATION_MODULE_PATHS) {
    if (!openedSet.has(path)) {
      const meta = getFoundationModuleMeta(path);
      return {
        nextModuleUrl: `${SITE_BASE}${path}`,
        nextModuleTitle: meta.title,
        nextModuleRef: meta.ref,
        nextModuleSection: meta.section,
        nextModuleLabel: meta.label,
        nextModulePositionInSection: meta.positionInSection,
      };
    }
  }
  const fallback = getFoundationModuleMeta(FOUNDATION_MODULE_PATHS[0]);
  return {
    nextModuleUrl: `${SITE_BASE}${FOUNDATION_MODULE_PATHS[0]}`,
    nextModuleTitle: fallback.title,
    nextModuleRef: fallback.ref,
    nextModuleSection: fallback.section,
    nextModuleLabel: fallback.label,
    nextModulePositionInSection: fallback.positionInSection,
  };
}

function nextBadgeKeyAfter(badgeKey) {
  const idx = BADGE_ORDER.findIndex((b) => b.key === badgeKey);
  return BADGE_ORDER[idx + 1]?.key || null;
}

async function fetchLongevityFields(supabase, memberId) {
  const { countBreadthFromMemberJson, countDistinctActiveMonths } = require("./academy-longevity-stats");
  const { data: events } = await supabase
    .from("academy_events")
    .select("event_type, created_at")
    .eq("member_id", memberId)
    .in("event_type", ACTIVITY_TYPES)
    .order("created_at", { ascending: true })
    .limit(2000);
  const { data: memberRow } = await supabase.from("ms_members_cache").select("raw").eq("member_id", memberId).maybeSingle();
  const rawJson = memberRow?.raw?.json || {};
  const breadth = countBreadthFromMemberJson(rawJson);
  const evts = events || [];
  return {
    distinctActiveMonthsAllTime: countDistinctActiveMonths(evts),
    appliedLearningOpened: breadth.appliedLearningOpened,
    practicePacksOpened: breadth.practicePacksOpened,
    pdfAssignmentsOpened: breadth.pdfAssignmentsOpened,
    lastActivityAt: evts.length ? evts[evts.length - 1].created_at : null,
  };
}

function progressToNextBadge(badgeKey, breakdown) {
  const empty = {
    modulesToNextBadge: 0,
    examsToNextBadge: 0,
    activeDaysToNextBadge: 0,
    percentToNextBadge: 0,
    nextBadge: "",
    nextBadgeKey: "",
  };
  if (!breakdown) return empty;
  const idx = BADGE_ORDER.findIndex((b) => b.key === badgeKey);
  const next = BADGE_ORDER[idx + 1] || null;
  if (!next) {
    return { ...empty, percentToNextBadge: 100 };
  }
  const gate = breakdown[next.key];
  if (!gate) {
    return { ...empty, nextBadge: next.label, nextBadgeKey: next.key };
  }
  const gap = remainingGapFromGate(next.key, gate);
  const modPct = gate.totalModulesTarget
    ? Math.min(100, Math.round(((gate.totalModulesOpened || 0) / gate.totalModulesTarget) * 100))
    : 0;
  return {
    modulesToNextBadge: gap.modules,
    examsToNextBadge: gap.exams,
    activeDaysToNextBadge: gap.activeDays,
    percentToNextBadge: modPct,
    nextBadge: next.label,
    nextBadgeKey: next.key,
  };
}

function formatActivityBlock(activity) {
  if (!activity) return "";
  const lines = [];
  if (activity.daysSinceLastLogin != null) {
    lines.push(`- **Last logged in** ${activity.daysSinceLastLogin} day(s) ago`);
  }
  if (activity.loginSessions) {
    lines.push(`- You've logged in **${activity.loginSessions}** time(s) during your trial`);
  }
  if (activity.modulesOpened != null) {
    lines.push(`- **${activity.modulesOpened} module(s)** opened`);
  }
  if (!lines.length) return "";
  return `\n**Your Academy activity so far**\n\n${lines.join("\n")}\n`;
}

async function fetchTrialContext(supabase, memberId) {
  const [trialRes, memberRes, convertedRes] = await Promise.all([
    supabase
      .from("academy_trial_history")
      .select("trial_start_at, trial_end_at, converted_at, reengagement_opted_out, reengagement_send_count")
      .eq("member_id", memberId)
      .order("trial_start_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("ms_members_cache")
      .select("email, name, raw, created_at, plan_summary")
      .eq("member_id", memberId)
      .maybeSingle(),
    supabase
      .from("academy_trial_history")
      .select("converted_at")
      .eq("member_id", memberId)
      .not("converted_at", "is", null)
      .limit(1),
  ]);
  const trial = trialRes.data;
  const plan = memberRes.data?.plan_summary || {};
  const member = memberRes.data || {};
  const everConverted = !!(convertedRes.data && convertedRes.data.length);
  const trialStartAt = trial?.trial_start_at || plan.trial_start_at || member.created_at || null;
  const trialEndAt = trial?.trial_end_at || plan.expiry_date || null;
  const hasConverted =
    Boolean(trial?.converted_at) || Boolean(plan.converted_at) || everConverted || isPaidPlan(plan);
  const isActiveTrial =
    !hasConverted && trialEndAt && new Date(trialEndAt).getTime() > Date.now();
  return {
    email: member.email || "",
    name: member.name || "",
    raw: member.raw,
    trialStartAt,
    trialEndAt,
    hasConverted,
    isActiveTrial,
    isPaid: isPaidPlan(plan),
    reengagementOptedOut: Boolean(trial?.reengagement_opted_out),
    reengagementSendCount: trial?.reengagement_send_count || 0,
    planSummary: plan,
  };
}

async function fetchCert2ExamsProgress(supabase, memberId) {
  const total = CERT2_MODULE_IDS.length;
  const { data, error } = await supabase
    .from("module_results_ms")
    .select("module_id, passed, attempt")
    .eq("memberstack_id", memberId)
    .in("module_id", CERT2_MODULE_IDS);
  if (error) return { passed: 0, total };
  const latest = {};
  for (const row of data || []) {
    const prev = latest[row.module_id];
    if (!prev || (row.attempt || 0) > (prev.attempt || 0)) latest[row.module_id] = row;
  }
  const passed = Object.values(latest).filter((r) => r.passed).length;
  return { passed, total };
}

async function fetchLastLoginAt(supabase, memberId) {
  const { data } = await supabase
    .from("academy_events")
    .select("created_at")
    .eq("member_id", memberId)
    .in("event_type", LOGIN_EVENT_TYPES)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.created_at || null;
}

async function countLoginSessions(supabase, memberId, sinceIso) {
  const { data } = await supabase
    .from("academy_events")
    .select("created_at")
    .eq("member_id", memberId)
    .in("event_type", LOGIN_EVENT_TYPES)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true })
    .limit(500);
  const events = data || [];
  if (!events.length) return 0;
  const WINDOW_MS = 30 * 60 * 1000;
  let sessions = 0;
  let lastTs = 0;
  events.forEach((ev) => {
    const ts = new Date(ev.created_at).getTime();
    if (!lastTs || ts - lastTs > WINDOW_MS) sessions += 1;
    lastTs = ts;
  });
  return sessions;
}

async function buildMemberEmailSnapshot(supabase, memberId, nowMs = Date.now()) {
  if (!supabase || !memberId) return null;
  const ctx = await fetchTrialContext(supabase, memberId);
  const [examCounts, cert2Progress] = await Promise.all([
    fetchExamPassCountsForMember(supabase, memberId, ctx.email),
    fetchCert2ExamsProgress(supabase, memberId),
  ]);
  const openedSet = buildOpenedSet(ctx.raw);
  const [longevity, activeWindow] = await Promise.all([
    fetchLongevityFields(supabase, memberId),
    fetchFirst14ActiveDays(supabase, memberId, ctx.trialStartAt),
  ]);
  const stats = mergeEngagementIntoStats(
    computeGateStatsFromRaw(
      ctx.raw,
      examCounts.foundationExamsPassed,
      examCounts.compositionExamsPassed
    ),
    longevity
  );
  const badge = evaluateFullBadge(stats, activeWindow.activeDays, activeWindow.engagementDegraded, {
    hasConverted: ctx.hasConverted,
    lastActivityAt: longevity.lastActivityAt,
    nowMs,
  });
  const progress = progressToNextBadge(badge.badge_key, badge.breakdown);
  const gapNextKey = nextBadgeKeyAfter(badge.badge_key);
  const badgeGapPhraseText = computeBadgeGapPhrase({
    nextBadgeKey: gapNextKey,
    breakdown: badge.breakdown,
    modulesOpened: stats.totalModulesOpened,
    engagementDegraded: activeWindow.engagementDegraded,
  });
  const nextMod = findNextUnopenedModule(openedSet);
  const lastLoginAt = await fetchLastLoginAt(supabase, memberId);
  const daysSinceLastLogin = lastLoginAt
    ? Math.max(0, Math.floor((nowMs - new Date(lastLoginAt).getTime()) / DAY_MS))
    : null;
  const trialDayNumber = ctx.trialStartAt ? londonTrialDayNumber(ctx.trialStartAt, nowMs) : null;
  const trialDaysRemaining =
    ctx.trialEndAt && ctx.isActiveTrial
      ? Math.max(0, Math.ceil((new Date(ctx.trialEndAt).getTime() - nowMs) / DAY_MS))
      : null;
  const sinceTrial = ctx.trialStartAt || new Date(nowMs - 90 * DAY_MS).toISOString();
  const loginSessions = await countLoginSessions(supabase, memberId, sinceTrial);
  const firstName = (ctx.name || "").split(/\s+/)[0] || "there";

  return {
    memberId,
    email: ctx.email,
    firstName,
    fullName: ctx.name || "there",
    currentBadge: badge.badge_key,
    currentBadgeLabel: badge.badge_label,
    modulesOpened: stats.totalModulesOpened,
    modulesToNextBadge: progress.modulesToNextBadge,
    examsToNextBadge: progress.examsToNextBadge,
    activeDaysToNextBadge: progress.activeDaysToNextBadge,
    percentToNextBadge: progress.percentToNextBadge,
    nextBadge: progress.nextBadge,
    badgeGapPhrase: badgeGapPhraseText,
    nextModuleTitle: nextMod.nextModuleTitle,
    nextModuleUrl: nextMod.nextModuleUrl,
    nextModuleRef: nextMod.nextModuleRef,
    nextModuleSection: nextMod.nextModuleSection,
    nextModuleLabel: nextMod.nextModuleLabel,
    nextModulePositionInSection: nextMod.nextModulePositionInSection,
    trialDayNumber,
    trialDaysRemaining,
    trialStartAt: ctx.trialStartAt,
    trialEndAt: ctx.trialEndAt,
    daysSinceLastLogin,
    lastLoginAt,
    loginSessions,
    upgradeUrl: UPGRADE_URL,
    activityBlock: formatActivityBlock({
      daysSinceLastLogin,
      loginSessions,
      modulesOpened: stats.totalModulesOpened,
    }),
    hasConverted: ctx.hasConverted,
    isActiveTrial: ctx.isActiveTrial,
    isPaid: ctx.isPaid,
    reengagementOptedOut: ctx.reengagementOptedOut,
    reengagementSendCount: ctx.reengagementSendCount,
    openedSetSize: openedSet.size,
    planSummary: ctx.planSummary || {},
    cert2ExamsPassed: cert2Progress.passed,
    cert2ExamsTotal: cert2Progress.total,
    cert2ExamsUrl: `${SITE_BASE}/academy/photography-exams-certification`,
  };
}

module.exports = {
  buildMemberEmailSnapshot,
  pathToTitle,
  findNextUnopenedModule,
  progressToNextBadge,
  formatActivityBlock,
  LOGIN_EVENT_TYPES,
};
