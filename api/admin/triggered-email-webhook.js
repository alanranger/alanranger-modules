// api/admin/triggered-email-webhook.js
//
// State-triggered email dispatcher. Cron runs daily (London 09:00 gate) but
// only sends when buildMemberEmailSnapshot() + trigger rules match.
//
// Query params:
//   stageKey   — single stage (required unless stage=all)
//   stage=all  — evaluate all sentBy=triggered-email-webhook stages (cronEnabled gates live send)
//   sendEmail  — false for dry-run preview JSON
//   forceSend  — with ?secret=, bypass London 09:00 gate for a manual live send
//   testEmail  — single-member preview/send (bypasses London gate + cronEnabled)
//   memberEmail — real-member dry-run; never sends to member; delivers preview to LIFECYCLE_BCC
//   secret     — ORPHANED_WEBHOOK_SECRET for manual calls

const { createClient } = require("@supabase/supabase-js");
const { EMAIL_STAGES, getStageByKey } = require("../../lib/emailStages");
const { buildMemberEmailSnapshot } = require("../../lib/member-email-snapshot");
const {
  evaluateStageTrigger,
  listEligibleMembers,
  memberAlreadySent,
} = require("../../lib/emailStageTriggers");
const { logEmailEvent } = require("../../lib/emailEvents");
const { renderStageEmail } = require("../../lib/emailTemplateRenderer");
const { londonHour } = require("../../lib/london-trial-days");
const {
  DAY2_DUMMY_PROFILES,
  DAY2_TEST_SUBJECT_PREFIX,
} = require("../../lib/day2EmailTestProfiles");
const { LIFECYCLE_BCC, realPreviewSubjectPrefix } = require("../../lib/lifecycleEmailConfig");
const { htmlFromMarkdown, plainTextFromMarkdown } = require("../../lib/emailHtml");
const { buildWinbackMergeVars } = require("../../lib/winback-email-vars");
const {
  generateUnsubToken,
  buildUnsubUrl,
  DASHBOARD_URL,
} = require("../../lib/reengage-link");
const { markWinbackExhausted } = require("../../lib/winback-exhaustion");
const { STAGE_KEYS } = require("../../lib/emailTemplateDefaults");
const { detectTriggerSource, logCronRun, shouldSendTriggeredEmail } = require("../../lib/emailCronHeartbeat");
const {
  buildPaidBadgeMergeVars,
  buildPaidRenewalMergeVars,
  recordBadgeCelebrations,
  buildFullBadgeContext,
  findBadgeCrossing,
  getCelebratedBadgeRank,
  parseRenewalContext,
} = require("../../lib/paid-lifecycle-email");
const {
  PAID_BADGE_TEST_PROFILES,
  PAID_BADGE_TEST_PREFIX,
  PAID_RENEWAL_TEST_PROFILE,
  PAID_RENEWAL_TEST_PREFIX,
} = require("../../lib/paid-badge-test-profiles");
const { isProtectedAccount } = require("../../lib/academy-pricing");

const WINBACK_TRIGGER_STAGES = new Set([STAGE_KEYS.DAY_PLUS_90]);

const SUPABASE_URL =
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    : null;

function parseBool(v, defaultVal) {
  if (v === undefined || v === null || v === "") return defaultVal;
  const s = String(v).toLowerCase();
  if (["false", "0", "no", "off"].includes(s)) return false;
  if (["true", "1", "yes", "on"].includes(s)) return true;
  return defaultVal;
}

const { authorizeSideEffect } = require("../../lib/adminSideEffectAuth");

function isRequestAuthorized(req) {
  return authorizeSideEffect(req).ok ? "ok" : "unauthorized";
}

// paid-badge-earned scans every paid member (expensive). Keep it on its own
// cron path — putting it in stage=all starves trial/quiet stages when it times out.
const STAGE_ALL_EXCLUDE = new Set(["paid-badge-earned"]);

function triggerStageKeys(stageKey) {
  if (stageKey === "all") {
    return EMAIL_STAGES.filter(
      (s) =>
        s.sentBy === "triggered-email-webhook" &&
        s.cronEnabled &&
        !s.deprecated &&
        !STAGE_ALL_EXCLUDE.has(s.key)
    ).map((s) => s.key);
  }
  return stageKey ? [stageKey] : [];
}

async function heartbeatStages(req, keys, extra) {
  const source = detectTriggerSource(req);
  for (const key of keys) {
    await logCronRun(supabase, {
      stage_key: key,
      webhook: "triggered-email-webhook",
      trigger_source: source,
      ...extra,
    });
  }
}

function shouldSendNow(req, testEmail, authOk) {
  return shouldSendTriggeredEmail({
    testEmail,
    sendEmail: parseBool(req.query.sendEmail, false),
    forceSend: parseBool(req.query.forceSend, false),
    authOk,
    londonHour: londonHour(Date.now()),
  });
}

function snapshotToVars(snapshot) {
  return {
    firstName: snapshot.firstName,
    fullName: snapshot.fullName,
    currentBadge: snapshot.currentBadgeLabel,
    modulesOpened: snapshot.modulesOpened,
    modulesToNextBadge: snapshot.modulesToNextBadge,
    examsToNextBadge: snapshot.examsToNextBadge,
    activeDaysToNextBadge: snapshot.activeDaysToNextBadge,
    percentToNextBadge: snapshot.percentToNextBadge,
    nextBadge: snapshot.nextBadge,
    badgeGapPhrase: snapshot.badgeGapPhrase,
    nextModuleTitle: snapshot.nextModuleTitle,
    nextModuleUrl: snapshot.nextModuleUrl,
    nextModuleRef: snapshot.nextModuleRef,
    nextModuleSection: snapshot.nextModuleSection,
    nextModuleLabel: snapshot.nextModuleLabel,
    trialDayNumber: snapshot.trialDayNumber,
    trialDaysRemaining: snapshot.trialDaysRemaining,
    daysSinceLastLogin: snapshot.daysSinceLastLogin,
    upgradeUrl: snapshot.upgradeUrl,
    activityBlock: snapshot.activityBlock,
    dashboardUrl: DASHBOARD_URL,
  };
}

async function resolveRenderVars(stageKey, memberId, snapshot, extra = {}) {
  if (stageKey === STAGE_KEYS.PAID_BADGE_EARNED && extra.badgeContext && extra.newBadgeKey) {
    return buildPaidBadgeMergeVars(extra.badgeContext, extra.newBadgeKey);
  }
  if (stageKey === STAGE_KEYS.PAID_RENEWAL_SOON && extra.badgeContext && extra.renewal) {
    return buildPaidRenewalMergeVars(extra.badgeContext, extra.renewal);
  }
  if (!WINBACK_TRIGGER_STAGES.has(stageKey)) return snapshotToVars(snapshot);
  const { data: trial } = await supabase
    .from("academy_trial_history")
    .select("reengagement_unsub_token, trial_end_at")
    .eq("member_id", memberId)
    .order("trial_start_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const token = trial?.reengagement_unsub_token || generateUnsubToken();
  const sendAtMs = Date.now();
  const daysLapsed = trial?.trial_end_at
    ? Math.floor((sendAtMs - new Date(trial.trial_end_at).getTime()) / 86400000)
    : null;
  return buildWinbackMergeVars(supabase, {
    memberId,
    member: { name: snapshot.fullName, email: snapshot.email },
    sendAtMs,
    unsubUrl: buildUnsubUrl(token),
    daysLapsed,
  });
}

async function afterWinbackTriggerSend(stageKey, memberId, unsubToken, sendAtMs) {
  if (stageKey !== STAGE_KEYS.DAY_PLUS_90) return;
  const nowIso = new Date(sendAtMs).toISOString();
  const expiresIso = new Date(sendAtMs + 7 * 86400000).toISOString();
  await supabase
    .from("academy_trial_history")
    .update({
      reengagement_last_sent_at: nowIso,
      reengagement_expires_at: expiresIso,
      reengagement_unsub_token: unsubToken,
    })
    .eq("member_id", memberId);
  await markWinbackExhausted(supabase, memberId);
}

async function sendMail(to, subject, body, listUnsubscribeUrl, memberId) {
  const { sendLifecycleMail } = require("../../lib/sendLifecycleMail");
  return sendLifecycleMail({
    to, subject, bodyMd: body, bcc: LIFECYCLE_BCC, listUnsubscribeUrl, memberId,
  });
}

async function buildPaidStageExtra(stageKey, memberId, snapshot) {
  if (stageKey === STAGE_KEYS.PAID_BADGE_EARNED) {
    const ctx = await buildFullBadgeContext(supabase, memberId);
    if (!ctx) return {};
    const celebratedRank = await getCelebratedBadgeRank(supabase, memberId);
    const crossing = findBadgeCrossing(ctx.badges, celebratedRank);
    if (!crossing) return {};
    return {
      badgeContext: ctx,
      newBadgeKey: crossing.emailBadgeKey,
      allCrossedKeys: crossing.allCrossedKeys,
    };
  }
  if (stageKey === STAGE_KEYS.PAID_RENEWAL_SOON) {
    const ctx = await buildFullBadgeContext(supabase, memberId);
    if (!ctx) return {};
    const renewal = parseRenewalContext(snapshot.planSummary || {}, Date.now());
    if (!renewal) return {};
    return { badgeContext: ctx, renewal };
  }
  return {};
}

async function processMemberStage(stageKey, memberId, snapshot, sendEmail, dryRun, extra = {}) {
  if (String(memberId || "").startsWith("demo_")) {
    return { memberId, status: "skipped", reason: "demo_invite" };
  }
  if (isProtectedAccount({ email: snapshot?.email, memberId })) {
    return { memberId, status: "skipped", reason: "internal_test_account" };
  }
  const toEmail = extra.testToEmail || snapshot.email;
  const vars = await resolveRenderVars(stageKey, memberId, snapshot, extra);
  const rendered = await renderStageEmail(supabase, stageKey, vars);
  if (!rendered) {
    return { memberId, status: "skipped", reason: "no template" };
  }
  if (!sendEmail) {
    return {
      memberId,
      status: "preview",
      preview: { subject: rendered.subject, body: rendered.body, html: htmlFromMarkdown(rendered.body) },
    };
  }
  const info = await sendMail(toEmail, rendered.subject, rendered.body, vars.unsubUrl || undefined, memberId);
  if (info?.suppressed) {
    return { memberId, status: "skipped", reason: info.reason || "internal_test_account" };
  }
  if (stageKey === STAGE_KEYS.PAID_BADGE_EARNED && extra.newBadgeKey && extra.allCrossedKeys) {
    await recordBadgeCelebrations(supabase, {
      memberId,
      email: snapshot.email,
      allCrossedKeys: extra.allCrossedKeys,
      emailedKey: extra.newBadgeKey,
      messageId: info.messageId,
      subject: rendered.subject,
      dryRun,
      deliveryStatus: info.deliveryStatus || "smtp_accepted",
    });
  } else {
    await logEmailEvent(supabase, {
      member_id: memberId,
      email: snapshot.email,
      stage_key: stageKey,
      status: "sent",
      messageId: info.messageId,
      subject: rendered.subject,
      dryRun,
      deliveryStatus: info.deliveryStatus || "smtp_accepted",
      eventDetail: extra.renewal ? extra.renewal.periodEndIso : null,
    });
  }
  if (WINBACK_TRIGGER_STAGES.has(stageKey)) {
    const tokenMatch = String(vars.unsubUrl || "").match(/token=([^&]+)/);
    const unsubToken = tokenMatch ? decodeURIComponent(tokenMatch[1]) : generateUnsubToken();
    await afterWinbackTriggerSend(stageKey, memberId, unsubToken, Date.now());
  }
  return {
    memberId,
    status: "sent",
    messageId: info.messageId,
    deliveryStatus: info.deliveryStatus,
    gmailVerified: !!info.gmailVerified,
  };
}

async function handleDummyTest(stageKey, testEmail, sendEmail, profileKey) {
  if (stageKey === STAGE_KEYS.PAID_BADGE_EARNED) {
    const profile = PAID_BADGE_TEST_PROFILES[profileKey];
    if (!profile) {
      return { success: false, error: `Unknown dummyTest profile: ${profileKey}` };
    }
    const rendered = await renderStageEmail(supabase, stageKey, profile);
    if (!rendered) return { success: false, error: "Template render failed" };
    const prefix = PAID_BADGE_TEST_PREFIX[profileKey] || "[TEST – paid-badge-earned]";
    const subject = `${prefix} ${rendered.subject}`;
    if (!sendEmail) {
      return {
        success: true,
        stageKey,
        testEmail,
        dummyTest: profileKey,
        preview: { subject, body: rendered.body, html: htmlFromMarkdown(rendered.body) },
      };
    }
    const info = await sendMail(testEmail, subject, rendered.body);
    await logEmailEvent(supabase, {
      member_id: "dummy-test-paid-badge",
      email: testEmail,
      stage_key: stageKey,
      status: "sent",
      messageId: info.messageId,
      subject,
      dryRun: false,
      eventDetail: profileKey,
      deliveryStatus: info.deliveryStatus || "smtp_accepted",
    });
    return {
      success: true,
      stageKey,
      testEmail,
      dummyTest: profileKey,
      messageId: info.messageId,
      subject,
    };
  }

  if (stageKey === STAGE_KEYS.PAID_RENEWAL_SOON && profileKey === "renewal") {
    const rendered = await renderStageEmail(supabase, stageKey, PAID_RENEWAL_TEST_PROFILE);
    if (!rendered) return { success: false, error: "Template render failed" };
    const subject = `${PAID_RENEWAL_TEST_PREFIX} ${rendered.subject}`;
    if (!sendEmail) {
      return {
        success: true,
        stageKey,
        testEmail,
        dummyTest: profileKey,
        preview: { subject, body: rendered.body, html: htmlFromMarkdown(rendered.body) },
      };
    }
    const info = await sendMail(testEmail, subject, rendered.body);
    await logEmailEvent(supabase, {
      member_id: "dummy-test-paid-renewal",
      email: testEmail,
      stage_key: stageKey,
      status: "sent",
      messageId: info.messageId,
      subject,
      dryRun: false,
      eventDetail: "2026-06-23T00:00:00.000Z",
    });
    return {
      success: true,
      stageKey,
      testEmail,
      dummyTest: profileKey,
      messageId: info.messageId,
      subject,
    };
  }

  const profile = DAY2_DUMMY_PROFILES[profileKey];
  if (!profile) {
    return { success: false, error: `Unknown dummyTest profile: ${profileKey}` };
  }
  const rendered = await renderStageEmail(supabase, stageKey, profile);
  if (!rendered) return { success: false, error: "Template render failed" };
  const prefix = DAY2_TEST_SUBJECT_PREFIX[profileKey] || "[TEST]";
  const subject = `${prefix} ${rendered.subject}`;
  if (!sendEmail) {
    return {
      success: true,
      stageKey,
      testEmail,
      dummyTest: profileKey,
      preview: { subject, body: rendered.body, html: htmlFromMarkdown(rendered.body) },
    };
  }
  const info = await sendMail(testEmail, subject, rendered.body);
  await logEmailEvent(supabase, {
    member_id: "dummy-test",
    email: testEmail,
    stage_key: stageKey,
    status: "sent",
    messageId: info.messageId,
    subject,
    dryRun: false,
  });
  return {
    success: true,
    stageKey,
    testEmail,
    dummyTest: profileKey,
    messageId: info.messageId,
    subject,
  };
}

async function handleRealMemberPreview(stageKey, memberEmail) {
  const { data } = await supabase
    .from("ms_members_cache")
    .select("member_id")
    .eq("email", memberEmail)
    .maybeSingle();
  if (!data?.member_id) {
    return { success: false, error: `No member found for memberEmail=${memberEmail}` };
  }
  const snapshot = await buildMemberEmailSnapshot(supabase, data.member_id);
  if (!snapshot) return { success: false, error: "Snapshot build failed" };
  const extra = await buildPaidStageExtra(stageKey, data.member_id, snapshot);
  const vars = await resolveRenderVars(stageKey, data.member_id, snapshot, extra);
  const rendered = await renderStageEmail(supabase, stageKey, vars);
  if (!rendered) return { success: false, error: "Template render failed" };
  const previewSubject = `${realPreviewSubjectPrefix(stageKey)} ${rendered.subject}`;
  const info = await sendMail(LIFECYCLE_BCC, previewSubject, rendered.body);
  return {
    success: true,
    stageKey,
    memberEmail,
    sendEmail: false,
    triggerMatched: await evaluateStageTrigger(supabase, snapshot, stageKey, data.member_id),
    snapshot: {
      modulesOpened: snapshot.modulesOpened,
      trialDayNumber: snapshot.trialDayNumber,
      daysSinceLastLogin: snapshot.daysSinceLastLogin,
      currentBadge: snapshot.currentBadgeLabel,
    },
    preview: { subject: rendered.subject, body: rendered.body, html: htmlFromMarkdown(rendered.body) },
    previewDeliveredTo: LIFECYCLE_BCC,
    previewMessageId: info.messageId,
  };
}

async function handleTestEmail(stageKey, testEmail, sendEmail) {
  const { data } = await supabase
    .from("ms_members_cache")
    .select("member_id")
    .eq("email", testEmail)
    .maybeSingle();
  if (!data?.member_id) {
    return { success: false, error: `No member found for testEmail=${testEmail}` };
  }
  const snapshot = await buildMemberEmailSnapshot(supabase, data.member_id);
  if (!snapshot) return { success: false, error: "Snapshot build failed" };
  const extra = await buildPaidStageExtra(stageKey, data.member_id, snapshot);
  const matches = await evaluateStageTrigger(supabase, snapshot, stageKey, data.member_id);
  const result = await processMemberStage(
    stageKey,
    data.member_id,
    snapshot,
    sendEmail,
    !sendEmail,
    { ...extra, testToEmail: sendEmail ? testEmail : null }
  );
  return {
    success: true,
    stageKey,
    testEmail,
    triggerMatched: matches,
    result,
    snapshot: {
      modulesOpened: snapshot.modulesOpened,
      trialDayNumber: snapshot.trialDayNumber,
      daysSinceLastLogin: snapshot.daysSinceLastLogin,
      currentBadge: snapshot.currentBadgeLabel,
    },
  };
}

async function runStageBulk(stageKey, sendEmail) {
  const stage = getStageByKey(stageKey);
  if (!stage) return { stageKey, error: "unknown stage" };
  if (!stage.cronEnabled && sendEmail) {
    return { stageKey, skipped: true, reason: "cronEnabled=false" };
  }
  const contactable = new Set();
  const { data: rows } = await supabase
    .from("ms_members_cache")
    .select("member_id")
    .not("email", "is", null);
  (rows || []).forEach((r) => contactable.add(r.member_id));
  try {
    const { dropRevoked } = require("../../lib/academySoftOptin");
    const kept = await dropRevoked(supabase, contactable);
    contactable.clear();
    kept.forEach((id) => contactable.add(id));
  } catch (err) {
    console.warn("[triggered-email] academy soft opt-in filter failed:", err.message);
  }

  const eligible = await listEligibleMembers(supabase, stageKey, contactable);
  const outcomes = [];
  for (const row of eligible) {
    const extra = {};
    if (stageKey === STAGE_KEYS.PAID_BADGE_EARNED) {
      extra.badgeContext = row.badgeContext;
      extra.newBadgeKey = row.newBadgeKey;
      extra.allCrossedKeys = row.allCrossedKeys;
    }
    if (stageKey === STAGE_KEYS.PAID_RENEWAL_SOON) {
      extra.badgeContext = row.badgeContext;
      extra.renewal = row.renewal;
    }
    try {
      outcomes.push(
        await processMemberStage(stageKey, row.memberId, row.snapshot, sendEmail, !sendEmail, extra)
      );
    } catch (err) {
      outcomes.push({ memberId: row.memberId, status: "failed", error: err.message });
      await logEmailEvent(supabase, {
        member_id: row.memberId,
        email: row.snapshot.email,
        stage_key: stageKey,
        status: "failed",
        messageId: err?.smtp?.messageId || null,
        error: err.message,
        dryRun: !sendEmail,
        deliveryStatus: err?.deliveryStatus || "smtp_fail",
      });
    }
  }
  const sent = outcomes.filter((o) => o.status === "sent").length;
  const failed = outcomes.filter((o) => o.status === "failed").length;
  const skipped = outcomes.filter((o) => o.status === "skipped" || o.status === "preview").length;
  return {
    stageKey,
    eligible: eligible.length,
    outcomes,
    members_evaluated: eligible.length,
    sent,
    failed,
    skipped_not_eligible: Math.max(0, eligible.length - sent - failed - skipped) + skipped,
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!supabase) {
    return res.status(500).json({ error: "Supabase not configured" });
  }
  const stageKey = req.query.stageKey || req.query.stage;
  const keys = triggerStageKeys(stageKey);
  const authResult = isRequestAuthorized(req);
  if (authResult === "unauthorized") {
    await heartbeatStages(req, keys.length ? keys : ["unknown"], {
      auth_ok: false,
      error: "unauthorized",
    });
    return res.status(401).json({ error: "Unauthorized" });
  }

  const testEmail = req.query.testEmail || null;
  const memberEmail = req.query.memberEmail || null;
  const dummyTest = req.query.dummyTest || null;
  const sendEmail = parseBool(req.query.sendEmail, false);

  try {
    if (memberEmail && stageKey && stageKey !== "all" && !sendEmail) {
      const payload = await handleRealMemberPreview(stageKey, memberEmail);
      return res.status(payload.success ? 200 : 400).json(payload);
    }

    if (testEmail && dummyTest && stageKey && stageKey !== "all") {
      const payload = await handleDummyTest(stageKey, testEmail, sendEmail, dummyTest);
      return res.status(payload.success ? 200 : 400).json(payload);
    }

    if (testEmail && stageKey && stageKey !== "all") {
      const payload = await handleTestEmail(stageKey, testEmail, sendEmail);
      return res.status(payload.success ? 200 : 400).json(payload);
    }

    if (sendEmail && !shouldSendNow(req, testEmail, authResult === "ok")) {
      await heartbeatStages(req, keys, {
        auth_ok: true,
        error: "gate:outside London 09:00",
      });
      return res.status(200).json({ success: true, skipped: true, reason: "outside London 09:00 gate" });
    }

    const results = [];
    const triggerSource = detectTriggerSource(req);
    for (const key of keys) {
      if (!key || !getStageByKey(key)) continue;
      await logCronRun(supabase, {
        stage_key: key,
        webhook: "triggered-email-webhook",
        trigger_source: triggerSource,
        auth_ok: true,
        members_evaluated: 0,
        sent: 0,
        skipped_not_eligible: 0,
        failed: 0,
        error: "gate:stage_started",
      });
      const result = await runStageBulk(key, sendEmail);
      results.push(result);
      await logCronRun(supabase, {
        stage_key: key,
        webhook: "triggered-email-webhook",
        trigger_source: triggerSource,
        auth_ok: true,
        members_evaluated: result.members_evaluated,
        sent: result.sent,
        skipped_not_eligible: result.skipped_not_eligible,
        failed: result.failed,
        error: result.error || null,
      });
    }
    return res.status(200).json({ success: true, sendEmail, results });
  } catch (err) {
    console.error("[triggered-email-webhook]", err);
    await heartbeatStages(req, keys.length ? keys : ["unknown"], {
      auth_ok: true,
      error: err.message || String(err),
    });
    return res.status(500).json({ success: false, error: err.message || String(err) });
  }
};
