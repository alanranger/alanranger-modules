/**
 * Orphaned signup nudge: Memberstack accounts with no plan, created in the last 48h.
 * Callers: Zapier (Schedule → Webhook). Auth: ORPHANED_WEBHOOK_SECRET or CRON_SECRET.
 */
const memberstackAdmin = require("@memberstack/admin");
const nodemailer = require("nodemailer");
const { createClient } = require("@supabase/supabase-js");
const { LIFECYCLE_BCC, lifecycleSmtpIdentity } = require("../../lib/lifecycleEmailConfig");
const { authorizeSideEffect } = require("../../lib/adminSideEffectAuth");
const { logEmailEvent } = require("../../lib/emailEvents");

const MEMBERSTACK_SECRET_KEY = process.env.MEMBERSTACK_SECRET_KEY;
const STAGE_KEY = "orphaned-signup";
const MAX_AGE_HOURS = 48;
const MIN_AGE_HOURS = 2;

if (!MEMBERSTACK_SECRET_KEY) {
  console.error("Error: MEMBERSTACK_SECRET_KEY must be set in environment variables");
}

const memberstack = memberstackAdmin.init(MEMBERSTACK_SECRET_KEY);

const _smtp = lifecycleSmtpIdentity();
let emailTransporter = null;
if (_smtp.user && _smtp.pass) {
  emailTransporter = nodemailer.createTransport({
    host: _smtp.host,
    port: _smtp.port,
    secure: _smtp.secure,
    auth: { user: _smtp.user, pass: _smtp.pass },
  });
}

function getSupabase() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

function greetingName(name) {
  const n = String(name || "").trim();
  if (!n || /^n\/?a$/i.test(n) || n === "-") return null;
  return n;
}

async function alreadySent(supabase, memberId, email) {
  if (!supabase) return false;
  let q = supabase
    .from("academy_email_events")
    .select("id")
    .eq("stage_key", STAGE_KEY)
    .eq("status", "sent")
    .eq("dry_run", false)
    .limit(1);
  if (memberId) q = q.eq("member_id", memberId);
  else q = q.eq("email", String(email || "").toLowerCase());
  const { data } = await q.maybeSingle();
  return !!data;
}

async function sendEmailToOrphanedMember(member) {
  if (!emailTransporter) {
    console.warn("[orphaned-webhook] Email not configured - skipping email send");
    return { sent: false, error: "Email not configured" };
  }

  const name = greetingName(member.name);
  const hi = name ? `Hi ${name},` : "Hi,";
  const emailSubject = "Complete Your Academy Signup - Action Required";
  const emailBody = `
${hi}

We noticed you started creating an account with Alan Ranger Photography Academy but didn't complete the checkout process.

Your Memberstack account was created, but no subscription plan was attached. To access the Academy content, you'll need to complete the signup process.

**What you need to do:**
1. Visit the Academy signup page
2. Complete the checkout process to select a trial or annual plan
3. Once complete, you'll have full access to all Academy content

**Important:** If you don't complete your signup within 8 hours of account creation, your account will be automatically removed.

If you have any questions or need help, please contact us.

Best regards,
Alan Ranger Photography Academy

---
This is an automated message.
  `.trim();

  try {
    const info = await emailTransporter.sendMail({
      from: _smtp.fromHeader,
      to: member.email,
      bcc: LIFECYCLE_BCC,
      subject: emailSubject,
      text: emailBody,
      html: emailBody.replace(/\n/g, "<br>")
    });
    return { sent: true, messageId: info.messageId };
  } catch (error) {
    console.error(`[orphaned-webhook] Error sending email:`, error.message);
    return { sent: false, error: error.message };
  }
}

function hasActivePlan(member) {
  if (member.planConnections) {
    if (Array.isArray(member.planConnections)) {
      return member.planConnections.length > 0 &&
        member.planConnections.some((plan) => {
          const status = (plan?.status || "").toUpperCase();
          return status === "ACTIVE" || status === "TRIALING";
        });
    }
    if (typeof member.planConnections === "object") {
      const connections = member.planConnections.data || member.planConnections.items || [];
      return Array.isArray(connections) && connections.length > 0 &&
        connections.some((plan) => {
          const status = (plan?.status || "").toUpperCase();
          return status === "ACTIVE" || status === "TRIALING";
        });
    }
  }
  if (member.plans) {
    const plans = Array.isArray(member.plans) ? member.plans : [];
    return plans.length > 0 && plans.some((plan) => {
      const status = (plan?.status || "").toUpperCase();
      return status === "ACTIVE" || status === "TRIALING";
    });
  }
  return false;
}

async function getOrphanedMembers() {
  const orphanedMembers = [];
  const now = new Date();
  const memberstackMembers = [];
  let after = null;
  const limit = 100;

  while (true) {
    const params = { limit };
    if (after) params.after = after;
    const { data: members, error: listError } = await memberstack.members.list(params);
    if (listError || !members || members.length === 0) break;
    memberstackMembers.push(...members);
    if (members.length < limit) break;
    after = members[members.length - 1]?.id || null;
    if (!after) break;
  }

  for (const member of memberstackMembers) {
    const email = member.auth?.email || member.email || "";
    if (!email || hasActivePlan(member)) continue;
    const createdAt = member.createdAt ? new Date(member.createdAt) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
    const hoursSinceCreation = (now - createdAt) / (1000 * 60 * 60);
    if (hoursSinceCreation < MIN_AGE_HOURS || hoursSinceCreation > MAX_AGE_HOURS) continue;
    orphanedMembers.push({
      member_id: member.id,
      email,
      name: member.name || null,
      created_at: member.createdAt || null,
      hours_since_creation: Math.round(hoursSinceCreation * 10) / 10
    });
  }
  return orphanedMembers;
}

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const auth = authorizeSideEffect(req);
  if (!auth.ok) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    if (!MEMBERSTACK_SECRET_KEY) {
      return res.status(500).json({
        success: false,
        error: "MEMBERSTACK_SECRET_KEY not configured",
        timestamp: new Date().toISOString()
      });
    }

    const supabase = getSupabase();
    const orphanedMembers = await getOrphanedMembers();
    const emailResults = [];
    let emailsSent = 0;
    let emailsFailed = 0;
    let emailsSkipped = 0;

    for (const member of orphanedMembers) {
      if (await alreadySent(supabase, member.member_id, member.email)) {
        emailsSkipped++;
        emailResults.push({ member_id: member.member_id, sent: false, skipped: true, reason: "already_sent" });
        continue;
      }
      const result = await sendEmailToOrphanedMember(member);
      emailResults.push({
        member_id: member.member_id,
        sent: result.sent,
        error: result.error || null
      });
      if (result.sent) {
        emailsSent++;
        await logEmailEvent(supabase, {
          member_id: member.member_id,
          email: member.email,
          stage_key: STAGE_KEY,
          status: "sent",
          messageId: result.messageId || null,
          subject: "Complete Your Academy Signup - Action Required",
          dryRun: false,
          sendSource: "automated",
          eventDetail: "orphaned-members-webhook"
        });
      } else {
        emailsFailed++;
      }
    }

    return res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
      orphaned_members_found: orphanedMembers.length,
      emails_sent: emailsSent,
      emails_failed: emailsFailed,
      emails_skipped: emailsSkipped,
      email_configured: !!emailTransporter,
      auth_via: auth.via
    });
  } catch (error) {
    console.error(`[orphaned-webhook] Failed:`, error);
    return res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
};
