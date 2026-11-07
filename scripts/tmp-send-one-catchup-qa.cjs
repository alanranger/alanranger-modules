/**
 * Send exactly one remaining catch-up email for Alan to QA the Stripe CTA.
 * Env MUST load before reengage-link is required.
 */
const fs = require("fs");

function loadEnvFile(file, { overwrite = false } = {}) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (overwrite || !(m[1] in process.env)) process.env[m[1]] = v.replace(/\\n/g, "\n");
  }
}
loadEnvFile(".env.vercel.tmp");
loadEnvFile(".env.local", { overwrite: true });

const { createClient } = require("@supabase/supabase-js");
const { sendLifecycleMail } = require("../lib/sendLifecycleMail");
const { logEmailEvent } = require("../lib/emailEvents");
const { renderStageEmail } = require("../lib/emailTemplateRenderer");
const { buildWinbackMergeVars } = require("../lib/winback-email-vars");
const {
  generateUnsubToken,
  buildUnsubUrl,
  buildPersonalUpgradeUrl,
} = require("../lib/reengage-link");
const { markWinbackExhausted } = require("../lib/winback-exhaustion");
const { htmlFromMarkdown, extractLinksFromHtml } = require("../lib/emailHtml");

const DETAIL = "catchup_2026-08-30_qa_stripe_cta";

const probe = buildPersonalUpgradeUrl("mem_probe", "probe@example.com", null, "REWIND20");
if (!probe.includes("/api/academy/reengage-checkout")) {
  console.error("FATAL bad probe", probe);
  process.exit(1);
}

const row = JSON.parse(fs.readFileSync("scripts/output/catchup-remaining34.json", "utf8"))[0];
if (!row) {
  console.error("no remaining recipients");
  process.exit(1);
}

const sb = createClient(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

(async () => {
  const token = row.reengagement_unsub_token || generateUnsubToken();
  const vars = await buildWinbackMergeVars(sb, {
    memberId: row.member_id,
    member: { email: row.email, name: row.name },
    sendAtMs: Date.now(),
    unsubUrl: buildUnsubUrl(token),
    daysLapsed: row.days_since_end,
  });
  console.log("to", row.email, "stage", row.stage_key);
  console.log("upgradeUrl", vars.upgradeUrl);
  if (!String(vars.upgradeUrl).includes("/api/academy/reengage-checkout")) {
    console.error("FATAL upgradeUrl is not Stripe checkout");
    process.exit(1);
  }

  const rendered = await renderStageEmail(sb, row.stage_key, vars);
  const html = htmlFromMarkdown(rendered.body);
  if (!rendered.body.includes("/api/academy/reengage-checkout") || !html.includes("/api/academy/reengage-checkout")) {
    console.error("FATAL rendered body/html missing checkout URL");
    console.error(rendered.body.slice(Math.max(0, rendered.body.indexOf("Do this next") - 20), rendered.body.indexOf("Do this next") + 400));
    process.exit(1);
  }
  const m = rendered.body.match(/\((https?:\/\/[^)\s]*reengage-checkout[^)]*)\)/);
  console.log("CTA markdown href=", m && m[1]);
  console.log("subject=", rendered.subject);

  const info = await sendLifecycleMail({
    to: row.email,
    subject: rendered.subject,
    bodyMd: rendered.body,
  });
  await logEmailEvent(sb, {
    member_id: row.member_id,
    email: row.email,
    stage_key: row.stage_key,
    status: "sent",
    messageId: info.messageId,
    subject: rendered.subject,
    dryRun: false,
    deliveryStatus: "gmail_verified",
    sendSource: "corrected_resend",
    eventDetail: DETAIL,
  });
  const nowIso = new Date().toISOString();
  await sb.from("academy_trial_history").update({
    reengagement_send_count: 4,
    reengagement_last_sent_at: nowIso,
    reengagement_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    reengagement_unsub_token: token,
    reengagement_sent_at: nowIso,
  }).eq("member_id", row.member_id);
  await markWinbackExhausted(sb, row.member_id);

  console.log("SENT ok messageId=", info.messageId);
  console.log("Check Gmail Sent + BCC copy for CTA = reengage-checkout");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
