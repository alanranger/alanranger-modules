/**
 * One-off catch-up: send the most-relevant REWIND email per member who
 * never got a Gmail-verified send for their current stage.
 * Batches of 25 with a pause between batches.
 *
 * Usage: node scripts/catchup-gmail-verified-sends.cjs
 * Requires scripts/output/catchup-recipients.json + .env.vercel.tmp + .env.local
 */
const fs = require("fs");
const path = require("path");

function loadEnvFile(file, { overwrite = false } = {}) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (overwrite || !(m[1] in process.env)) {
      process.env[m[1]] = v.replace(/\\n/g, "\n");
    }
  }
}
// MUST load env before requiring reengage-link / winback helpers.
loadEnvFile(".env.vercel.tmp");
loadEnvFile(".env.local", { overwrite: true });

const { createClient } = require("@supabase/supabase-js");
const { sendLifecycleMail } = require("../lib/sendLifecycleMail");
const { logEmailEvent } = require("../lib/emailEvents");
const { renderStageEmail } = require("../lib/emailTemplateRenderer");
const { buildWinbackMergeVars } = require("../lib/winback-email-vars");
const { generateUnsubToken, buildUnsubUrl, buildPersonalUpgradeUrl } = require("../lib/reengage-link");
const { markWinbackExhausted } = require("../lib/winback-exhaustion");

const BATCH = 25;
const PAUSE_MS = 2 * 60 * 1000;
const DETAIL = "catchup_2026-08-30_gmail_verified";
const DETAIL_CORRECTED = "catchup_2026-08-30_stripe_cta_corrected";

if (!process.env.REENGAGE_LINK_SECRET || process.env.REENGAGE_LINK_SECRET.length < 20) {
  console.error("FATAL: REENGAGE_LINK_SECRET required — do not fall back to ORPHANED for live CTAs");
  process.exit(1);
}
const probe = buildPersonalUpgradeUrl("mem_probe", "probe@example.com", null, "REWIND20");
if (!probe.includes("/api/academy/reengage-checkout")) {
  console.error("FATAL: upgradeUrl probe is not Stripe checkout:", probe);
  process.exit(1);
}
console.log("upgradeUrl probe ok:", probe.slice(0, 80) + "…");

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("missing supabase credentials");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const RUNG_COUNT = {
  "day-plus-20": 1,
  "day-plus-30": 2,
  "day-plus-60": 3,
  "day-plus-90": 4,
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function alreadyVerified(memberId, stageKey) {
  const { count } = await supabase
    .from("academy_email_events")
    .select("id", { count: "exact", head: true })
    .eq("member_id", memberId)
    .eq("stage_key", stageKey)
    .eq("status", "sent")
    .eq("delivery_status", "gmail_verified")
    .eq("dry_run", false);
  return (count || 0) > 0;
}

async function stampRewindProgress(row, stageKey) {
  const n = RUNG_COUNT[stageKey];
  if (!n) return;
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 7 * 86400000).toISOString();
  const token = row.reengagement_unsub_token || generateUnsubToken();
  await supabase
    .from("academy_trial_history")
    .update({
      reengagement_send_count: n,
      reengagement_last_sent_at: nowIso,
      reengagement_expires_at: expiresIso,
      reengagement_unsub_token: token,
      reengagement_sent_at: nowIso,
    })
    .eq("member_id", row.member_id);
  if (stageKey === "day-plus-90") {
    await markWinbackExhausted(supabase, row.member_id);
  }
  return token;
}

async function sendOne(row) {
  const stageKey = row.stage_key;
  if (await alreadyVerified(row.member_id, stageKey)) {
    return { status: "skipped", reason: "already_gmail_verified" };
  }
  const token = row.reengagement_unsub_token || generateUnsubToken();
  const unsubUrl = buildUnsubUrl(token);
  const vars = await buildWinbackMergeVars(supabase, {
    memberId: row.member_id,
    member: { email: row.email, name: row.name },
    sendAtMs: Date.now(),
    unsubUrl,
    daysLapsed: row.days_since_end,
  });
  const rendered = await renderStageEmail(supabase, stageKey, vars);
  if (!rendered?.subject || !rendered?.body) {
    return { status: "failed", reason: "template_render_failed" };
  }

  try {
    const info = await sendLifecycleMail({
      to: row.email,
      subject: rendered.subject,
      bodyMd: rendered.body,
    });
    await logEmailEvent(supabase, {
      member_id: row.member_id,
      email: row.email,
      stage_key: stageKey,
      status: "sent",
      messageId: info.messageId,
      subject: rendered.subject,
      dryRun: false,
      deliveryStatus: "gmail_verified",
      sendSource: "corrected_resend",
      eventDetail: DETAIL,
    });
    await stampRewindProgress({ ...row, reengagement_unsub_token: token }, stageKey);
    return {
      status: "sent",
      messageId: info.messageId,
      response: info.response,
    };
  } catch (err) {
    await logEmailEvent(supabase, {
      member_id: row.member_id,
      email: row.email,
      stage_key: stageKey,
      status: "failed",
      messageId: err?.smtp?.messageId || null,
      error: err.message,
      subject: rendered.subject,
      dryRun: false,
      deliveryStatus: err?.deliveryStatus || "smtp_fail",
      sendSource: "corrected_resend",
      eventDetail: DETAIL,
    });
    return { status: "failed", reason: err.message };
  }
}

async function main() {
  const recipients = JSON.parse(
    fs.readFileSync(path.join("scripts/output/catchup-recipients.json"), "utf8")
  );
  console.log("recipients", recipients.length, "batch", BATCH, "pauseMs", PAUSE_MS);

  const results = [];
  for (let i = 0; i < recipients.length; i += BATCH) {
    const batch = recipients.slice(i, i + BATCH);
    const batchNo = Math.floor(i / BATCH) + 1;
    const totalBatches = Math.ceil(recipients.length / BATCH);
    console.log(`\n=== batch ${batchNo}/${totalBatches} (${batch.length}) ===`);

    for (const row of batch) {
      const t0 = Date.now();
      const out = await sendOne(row);
      results.push({
        member_id: row.member_id,
        email: row.email,
        stage_key: row.stage_key,
        ...out,
        ms: Date.now() - t0,
      });
      console.log(
        out.status,
        row.stage_key,
        row.email,
        out.messageId || out.reason || ""
      );
      await sleep(1500);
    }

    if (i + BATCH < recipients.length) {
      console.log(`pausing ${PAUSE_MS / 1000}s before next batch…`);
      await sleep(PAUSE_MS);
    }
  }

  const summary = { sent: 0, failed: 0, skipped: 0, byStage: {} };
  for (const r of results) {
    summary[r.status] = (summary[r.status] || 0) + 1;
    if (!summary.byStage[r.stage_key]) {
      summary.byStage[r.stage_key] = { sent: 0, failed: 0, skipped: 0 };
    }
    summary.byStage[r.stage_key][r.status] =
      (summary.byStage[r.stage_key][r.status] || 0) + 1;
  }

  const outPath = "scripts/output/catchup-send-results-LATEST.json";
  fs.writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2));
  console.log("\nSUMMARY", JSON.stringify(summary, null, 2));
  console.log("wrote", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
