// /api/academy/engagement-summary.js
// Engagement summary for dashboard badge gate + proximity messaging.
// Foundation active days = distinct login/module/exam days since trial start (not a 14-day cap).

const memberstackAdmin = require("@memberstack/admin");
const { createClient } = require("@supabase/supabase-js");
const {
  setCorsHeaders,
  handlePreflight,
  getMemberstackToken,
  getMemberstackMemberId,
} = require("../exams/_cors");
const { isFoundationPath } = require("../../lib/foundation-module-paths");
const {
  countBreadthFromMemberJson,
  countDistinctActiveMonths,
  countDistinctActiveDays,
} = require("../../lib/academy-longevity-stats");

const WINDOW_DAYS = 14;
const CACHE_TTL_MS = 5 * 60 * 1000;
const DAY_MS = 86_400_000;
const MAX_TRIAL_DAYS = 30;
const ALLOWED_ORIGINS = ["https://www.alanranger.com", "https://alanranger.com"];
const ACTIVITY_TYPES = ["login", "member_login", "module_open", "exam_start", "exam_submit"];
const LOGIN_TYPES = new Set(["login", "member_login"]);

const cache = new Map();

function checkOrigin(req) {
  const origin = req.headers.origin || "";
  const referer = req.headers.referer || "";
  const originOk = ALLOWED_ORIGINS.some((o) => origin === o || origin.startsWith(o + "/"));
  const refererOk = ALLOWED_ORIGINS.some((o) => referer.startsWith(o));
  return originOk || refererOk;
}

function parseDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getCached(memberId) {
  const row = cache.get(memberId);
  if (!row || Date.now() - row.at > CACHE_TTL_MS) return null;
  return row.payload;
}

function setCached(memberId, payload) {
  cache.set(memberId, { at: Date.now(), payload });
}

async function resolveMemberId(req) {
  let memberstack = null;
  if (process.env.MEMBERSTACK_SECRET_KEY) {
    try {
      memberstack = memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
    } catch (e) {
      console.warn("[engagement-summary] Memberstack init failed:", e.message);
    }
  }

  const token = getMemberstackToken(req);
  if (token && memberstack) {
    try {
      const { id } = await memberstack.verifyToken({ token });
      return id;
    } catch (e) {
      console.warn("[engagement-summary] Token verify failed:", e.message);
    }
  }

  return getMemberstackMemberId(req);
}

function isPaidPlan(plan = {}) {
  if (plan.is_paid) return true;
  const type = plan.plan_type;
  return type === "annual" || type === "monthly";
}

function trialSpanDays(trialStartAt, trialEndAt) {
  const start = parseDate(trialStartAt);
  const end = parseDate(trialEndAt);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / DAY_MS);
}

function deriveTrialStatus(ctx) {
  const plan = ctx.planSummary || {};
  const hasConverted =
    Boolean(ctx.convertedAt) || Boolean(ctx.everConverted) || isPaidPlan(plan);
  if (hasConverted) {
    return { isTrial: false, daysLeftInTrial: null, hasConverted: true };
  }

  const start = parseDate(ctx.trialStartAt);
  const end = parseDate(ctx.trialEndAt);
  if (!start || !end) {
    return { isTrial: false, daysLeftInTrial: null, hasConverted: false };
  }

  const spanDays = trialSpanDays(ctx.trialStartAt, ctx.trialEndAt);
  const lengthDays = ctx.trialLengthDays || spanDays;
  const paidTerm = plan.plan_type === "annual" || plan.plan_type === "monthly";
  if (
    paidTerm ||
    (spanDays != null && spanDays > MAX_TRIAL_DAYS) ||
    (lengthDays != null && lengthDays > MAX_TRIAL_DAYS)
  ) {
    return { isTrial: false, daysLeftInTrial: null, hasConverted: paidTerm || isPaidPlan(plan) };
  }

  const now = Date.now();
  if (end.getTime() <= now) {
    return { isTrial: false, daysLeftInTrial: null, hasConverted: false };
  }

  const daysLeft = Math.ceil((end.getTime() - now) / DAY_MS);
  return { isTrial: true, daysLeftInTrial: daysLeft, hasConverted: false };
}

async function fetchMemberPlan(supabase, memberId) {
  const { data, error } = await supabase
    .from("ms_members_cache")
    .select("created_at, plan_summary")
    .eq("member_id", memberId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function fetchEverConverted(supabase, memberId) {
  const { data, error } = await supabase
    .from("academy_trial_history")
    .select("converted_at")
    .eq("member_id", memberId)
    .not("converted_at", "is", null)
    .limit(1);
  if (error) throw error;
  return !!(data && data.length);
}

async function fetchTrialWindow(supabase, memberId) {
  const [trialRes, member, everConverted] = await Promise.all([
    supabase
      .from("academy_trial_history")
      .select("trial_start_at, trial_end_at, converted_at, trial_length_days")
      .eq("member_id", memberId)
      .order("trial_start_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    fetchMemberPlan(supabase, memberId),
    fetchEverConverted(supabase, memberId),
  ]);
  if (trialRes.error) throw trialRes.error;

  const plan = member?.plan_summary || {};
  const trial = trialRes.data;

  if (trial && trial.trial_start_at) {
    return {
      trialStartAt: trial.trial_start_at,
      trialEndAt: trial.trial_end_at || null,
      convertedAt: trial.converted_at || null,
      trialLengthDays: trial.trial_length_days || null,
      planSummary: plan,
      everConverted,
    };
  }

  return {
    trialStartAt: plan.trial_start_at || member?.created_at || null,
    trialEndAt: plan.expiry_date || null,
    convertedAt: plan.converted_at || null,
    trialLengthDays: plan.trial_length_days || null,
    planSummary: plan,
    everConverted,
  };
}

async function fetchWindowEvents(supabase, memberId, startIso, endIso) {
  const { data, error } = await supabase
    .from("academy_events")
    .select("event_type, path, created_at")
    .eq("member_id", memberId)
    .in("event_type", ACTIVITY_TYPES)
    .gte("created_at", startIso)
    .lt("created_at", endIso)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

async function fetchAllActivityEvents(supabase, memberId) {
  const pageSize = 1000;
  let from = 0;
  const rows = [];
  while (true) {
    const { data, error } = await supabase
      .from("academy_events")
      .select("event_type, created_at")
      .eq("member_id", memberId)
      .in("event_type", ACTIVITY_TYPES)
      .order("created_at", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

async function fetchMemberJsonRaw(supabase, memberId) {
  const { data, error } = await supabase
    .from("ms_members_cache")
    .select("raw")
    .eq("member_id", memberId)
    .maybeSingle();
  if (error) throw error;
  return data?.raw?.json || null;
}

async function fetchLongevityFields(supabase, memberId) {
  const [events, memberJson] = await Promise.all([
    fetchAllActivityEvents(supabase, memberId),
    fetchMemberJsonRaw(supabase, memberId),
  ]);
  const breadth = countBreadthFromMemberJson(memberJson || {});
  return {
    distinctActiveMonthsAllTime: countDistinctActiveMonths(events),
    distinctActiveDaysAllTime: countDistinctActiveDays(events),
    appliedLearningOpened: breadth.appliedLearningOpened,
    practicePacksOpened: breadth.practicePacksOpened,
    pdfAssignmentsOpened: breadth.pdfAssignmentsOpened,
  };
}

async function fetchLastActivityAt(supabase, memberId) {
  const { data, error } = await supabase
    .from("academy_events")
    .select("created_at")
    .eq("member_id", memberId)
    .in("event_type", ACTIVITY_TYPES)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.created_at || null;
}

async function fetchExamStats(supabase, memberId, startIso, endIso) {
  const { data, error } = await supabase
    .from("module_results_ms")
    .select("module_id, passed, created_at")
    .eq("memberstack_id", memberId)
    .gte("created_at", startIso)
    .lt("created_at", endIso);
  if (error) throw error;

  const rows = data || [];
  const modules = new Set();
  let examsPassed = 0;
  rows.forEach((row) => {
    if (row.module_id) modules.add(row.module_id);
    if (row.passed) examsPassed++;
  });
  return { examsAttempted: modules.size, examsPassed };
}

function summariseEvents(events) {
  const activeDays = new Set();
  const foundationPaths = new Set();
  let loginsFirst14d = 0;
  let lastInWindow = null;

  events.forEach((row) => {
    if (!row.created_at) return;
    activeDays.add(row.created_at.slice(0, 10));
    lastInWindow = row.created_at;
    if (LOGIN_TYPES.has(row.event_type)) loginsFirst14d++;
    if (row.event_type === "module_open" && row.path && isFoundationPath(row.path)) {
      foundationPaths.add(row.path);
    }
  });

  return {
    modulesOpened: foundationPaths.size,
    loginsFirst14d,
    distinctActiveDaysFirst14d: activeDays.size,
    lastInWindow,
  };
}

async function buildSummary(supabase, memberId, includeLongevity) {
  const trialWindow = await fetchTrialWindow(supabase, memberId);
  const trialStatus = deriveTrialStatus(trialWindow);
  const { trialStartAt, trialEndAt } = trialWindow;
  const start = parseDate(trialStartAt);
  const now = Date.now();
  const daysSinceSignup = start ? Math.floor((now - start.getTime()) / DAY_MS) : null;

  if (!start) {
    const [lastActivityAt, longevity] = await Promise.all([
      fetchLastActivityAt(supabase, memberId),
      includeLongevity ? fetchLongevityFields(supabase, memberId) : null,
    ]);
    return {
      trialStartAt: null,
      trialEndAt: trialEndAt || null,
      daysSinceSignup: null,
      windowDays: WINDOW_DAYS,
      modulesOpened: 0,
      examsAttempted: 0,
      examsPassed: 0,
      loginsFirst14d: 0,
      distinctActiveDaysFirst14d: 0,
      lastActivityAt,
      ...trialStatus,
      ...(includeLongevity ? longevity : {}),
    };
  }

  const windowEnd = new Date(start.getTime() + WINDOW_DAYS * DAY_MS);
  const startIso = start.toISOString();
  const endIso = windowEnd.toISOString();

  const fetches = [
    fetchWindowEvents(supabase, memberId, startIso, endIso),
    fetchExamStats(supabase, memberId, startIso, endIso),
    fetchLastActivityAt(supabase, memberId),
  ];
  if (includeLongevity) fetches.push(fetchLongevityFields(supabase, memberId));
  else fetches.push(fetchAllActivityEvents(supabase, memberId));
  const results = await Promise.all(fetches);
  const events = results[0];
  const examStats = results[1];
  const lastActivityAt = results[2];
  const extra = results[3];
  const longevity = includeLongevity ? extra : null;
  const gateActiveDays = includeLongevity
    ? extra.distinctActiveDaysAllTime
    : countDistinctActiveDays(extra);

  const eventStats = summariseEvents(events);
  return {
    trialStartAt: startIso,
    trialEndAt: trialEndAt || null,
    daysSinceSignup,
    windowDays: WINDOW_DAYS,
    modulesOpened: eventStats.modulesOpened,
    examsAttempted: examStats.examsAttempted,
    examsPassed: examStats.examsPassed,
    loginsFirst14d: eventStats.loginsFirst14d,
    distinctActiveDaysFirst14d: gateActiveDays,
    lastActivityAt: lastActivityAt || eventStats.lastInWindow,
    ...trialStatus,
    ...(includeLongevity ? longevity : {}),
  };
}

module.exports = async (req, res) => {
  if (handlePreflight(req, res)) return;
  setCorsHeaders(res);

  try {
    if (req.method !== "GET") {
      return res.status(405).json({ error: "Method Not Allowed" });
    }

    if (!checkOrigin(req)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const memberId = await resolveMemberId(req);
    if (!memberId) {
      return res.status(401).json({ error: "Not logged in" });
    }

    const cached = getCached(memberId);
    if (cached) {
      return res.status(200).json({ ...cached, cached: true });
    }

    const supabase = createClient(
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const windowMode = String(req.query?.window || "").toLowerCase();
    const includeLongevity = windowMode === "all";
    const summary = await buildSummary(supabase, memberId, includeLongevity);
    setCached(memberId, summary);
    return res.status(200).json({ ...summary, cached: false });
  } catch (e) {
    console.error("[engagement-summary] Error:", e);
    return res.status(500).json({ error: "Server error" });
  }
};
