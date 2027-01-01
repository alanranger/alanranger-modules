// API endpoint to identify members with trials expiring soon and send reminder emails
// This endpoint identifies members with trial plans expiring in X days and emails them automatically
// Designed to be called by Vercel Cron (native scheduling) or Zapier (legacy).
//
// Query parameters:
// - daysAhead: Number of days before expiry to send reminder (default: 7)
//   Accepted values (matches the supported email templates):
//     daysAhead=7   → Day -7 mid-trial reminder
//     daysAhead=1   → Day -1 final-day reminder
//     daysAhead=-7  → Day +7 SAVE20 email (offer valid Day +7 to Day +14)
//   Note: the Day +20/+30/+60 REWIND20 follow-ups live in a separate webhook
//   (api/admin/lapsed-trial-reengagement-webhook.js), NOT here.
// - sendEmail: Set to false | 0 | no | off to only return JSON (dry-run preview).
// - testEmail: Send a single test (still respects sendEmail=false for dry-run preview)
// - forceDaysUntilExpiry: Override the computed days-until-expiry for test sends.
// - secret: ORPHANED_WEBHOOK_SECRET (query param) for manual invocations.
//
// Vercel Cron invocations authenticate automatically via the `authorization:
// Bearer <CRON_SECRET>` header — Vercel sets `CRON_SECRET` and injects the
// header on each scheduled run, so no query param is needed in vercel.json.
//
// Because a single global UTC schedule can't hit "09:00 London" year-round
// (BST shifts it by an hour), each stage is scheduled twice a day — 08:00 UTC
// and 09:00 UTC — and the handler below **only sends mail** when the current
// London hour is 9. The second slot no-ops. This gate applies to every bulk
// send (not only when Vercel sets `x-vercel-cron`), otherwise the 09:00 UTC
// run still delivered mail at 10:00 UK. Dry runs (`sendEmail=false`) and
// single-recipient admin tests (`testEmail=`) may run outside that window.
//
// All emails link members to https://www.alanranger.com/academy/dashboard, where
// the locked-dashboard snippet detects the trial state (via /api/academy/trial-status)
// and opens the upgrade modal with SAVE20 auto-applied when they are within the
// Day +7 → Day +14 window. Override with env var ACADEMY_UPGRADE_URL if needed.
// TRIAL_REMINDER_USE_STRIPE_CHECKOUT=true restores per-member Stripe Checkout URLs,
// but this is not recommended — the dashboard modal now creates Stripe sessions
// with the correct Memberstack metadata so the Memberstack plan auto-attaches
// after payment. Stripe sessions built from this webhook lack that metadata
// and will orphan the subscription on an unknown Stripe customer.

const { createClient } = require("@supabase/supabase-js");
const memberstackAdmin = require("@memberstack/admin");
const { LIFECYCLE_BCC } = require("../../lib/lifecycleEmailConfig");
const nodemailer = require("nodemailer");
const stripe = require("stripe");
const crypto = require("crypto");
const { logEmailEvent, stageKeyForTrialReminder } = require("../../lib/emailEvents");
const { logCronRun, detectTriggerSource } = require("../../lib/emailCronHeartbeat");
const { sendLifecycleMail, smtpConfig } = require("../../lib/sendLifecycleMail");
const { isProtectedAccount } = require("../../lib/academy-pricing");
const { STAGE_KEYS } = require("../../lib/emailTemplateDefaults");
const { renderStageEmail } = require("../../lib/emailTemplateRenderer");
const { buildMemberEmailSnapshot } = require("../../lib/member-email-snapshot");
const { buildPersonalUpgradeUrl } = require("../../lib/reengage-link");
const { couponForLifecycleStage } = require("../../lib/lifecycle-stage-coupon");
const { buildMonthlyOfferBlock, monthlyCheckoutUrl } = require("../../lib/monthly-offer-block");
const { htmlFromMarkdown, plainTextFromMarkdown } = require("../../lib/emailHtml");
const { memberAlreadySent } = require("../../lib/emailStageTriggers");
const { getFoundationModuleMeta } = require("../../lib/foundation-module-meta");
const { FOUNDATION_MODULE_PATHS } = require("../../lib/academy-module-paths");
const { PRICING } = require("../../lib/academy-pricing");
const { readMonthlyOfferEnabled } = require("../../lib/academy-monthly-offer");

// Vercel docs in this repo use SUPABASE_URL (server-only). Client builds may use NEXT_PUBLIC_SUPABASE_URL.
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    : null;

if (!supabase) {
  console.error(
    "[trial-expiry-reminder] Supabase not configured: set SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL)"
  );
}

// Get Memberstack key from environment
const MEMBERSTACK_SECRET_KEY = process.env.MEMBERSTACK_SECRET_KEY;

if (!MEMBERSTACK_SECRET_KEY) {
  console.error("Error: MEMBERSTACK_SECRET_KEY must be set in environment variables");
}

const memberstack = memberstackAdmin.init(MEMBERSTACK_SECRET_KEY);

// Every trial reminder email links to the Academy dashboard. The dashboard
// snippet detects the trial state and opens the upgrade modal with SAVE20
// auto-applied inside the grace window. Using a single URL keeps the
// Memberstack session, Stripe customer id and Supabase trial row all
// stitched together through the upgrade flow.
const { DASHBOARD_URL, LOGIN_URL, abs, PATHS } = require("../../lib/site-urls");
const MEMBERSTACK_UPGRADE_URL =
  process.env.ACADEMY_UPGRADE_URL || DASHBOARD_URL;
const UPGRADE_URL_FALLBACK = MEMBERSTACK_UPGRADE_URL;
// Vercel base URL for our own serverless endpoints. Used for the reengage
// redirect hop that guarantees login-page email prefill survives Memberstack
// gating (see api/academy/reengage-redirect.js).
const API_BASE_URL =
  process.env.ACADEMY_API_BASE_URL || "https://alanranger-modules.vercel.app";
const REENGAGE_REDIRECT_URL = `${API_BASE_URL}/api/academy/reengage-redirect`;

// Shared HMAC secret for per-member deep-link tokens. Same fallback chain as
// the REWIND20 webhook so both sets of emails use identical link signing.
// Verified server-side by api/academy/verify-reengage-token.js.
const REENGAGE_LINK_SECRET =
  process.env.REENGAGE_LINK_SECRET || process.env.ORPHANED_WEBHOOK_SECRET || "";
const REENGAGE_TOKEN_VERSION = 1;
// Tokens in trial-expiry-reminder emails exist purely to auto-fill the login
// form (and re-open the upgrade modal if the member is already signed in).
// Coupon eligibility is still decided server-side via /api/academy/trial-status,
// so a 30-day validity window is plenty across all reminder stages.
const REENGAGE_TOKEN_TTL_DAYS = 30;

function base64UrlEncode(input) {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function signReengageToken(memberId, email, expiresAtMs) {
  if (!REENGAGE_LINK_SECRET) return null;
  const payload = {
    v: REENGAGE_TOKEN_VERSION,
    mid: memberId,
    em: email || null,
    exp: expiresAtMs,
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", REENGAGE_LINK_SECRET)
    .update(payloadB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${payloadB64}.${sig}`;
}

function buildPersonalDashboardUrl(memberId, memberEmail) {
  if (!memberId) return MEMBERSTACK_UPGRADE_URL;
  const expiresAtMs = Date.now() + REENGAGE_TOKEN_TTL_DAYS * 86400000;
  const token = signReengageToken(memberId, memberEmail, expiresAtMs);
  if (!token) return MEMBERSTACK_UPGRADE_URL; // secret missing → fall back cleanly
  // Route via our Vercel redirect so the login page always receives
  // ar_rewind_email, even when Memberstack gating strips query params on
  // the /academy/dashboard → /academy/login hop.
  return `${REENGAGE_REDIRECT_URL}?t=${encodeURIComponent(token)}`;
}

// Annual membership price ID from Memberstack
const ANNUAL_MEMBERSHIP_PRICE_ID = "prc_annual-membership-jj7y0h89";

// Stripe configuration (only used when TRIAL_REMINDER_USE_STRIPE_CHECKOUT=true)
const USE_STRIPE_CHECKOUT_IN_EMAIL =
  String(process.env.TRIAL_REMINDER_USE_STRIPE_CHECKOUT || "").toLowerCase() === "true";
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const STRIPE_PRICE_ID = process.env.STRIPE_ANNUAL_PRICE_ID; // Stripe price ID for annual membership

// Debug: Log Stripe configuration at module load
console.log(`[trial-expiry-reminder] Module load - STRIPE_SECRET_KEY exists: ${!!STRIPE_SECRET_KEY}, STRIPE_ANNUAL_PRICE_ID exists: ${!!STRIPE_PRICE_ID}, value: ${STRIPE_PRICE_ID || 'NOT SET'}`);

// Initialize Stripe if key is available
let stripeClient = null;
if (STRIPE_SECRET_KEY) {
  stripeClient = stripe(STRIPE_SECRET_KEY);
  console.log(`[trial-expiry-reminder] Stripe client initialized: ${!!stripeClient}`);
} else {
  console.warn(`[trial-expiry-reminder] STRIPE_SECRET_KEY not found, Stripe client not initialized`);
}

// Create email transporter (kept for email_configured probes in the JSON
// response). Actual sends go through sendLifecycleMail so we only log "sent"
// when SMTP accepts the primary recipient — nodemailer's messageId alone is
// generated locally and proved to be a liar for day-minus-1 phantoms.
let emailTransporter = null;
const _smtp = smtpConfig();
if (_smtp.user && _smtp.pass) {
  emailTransporter = nodemailer.createTransport({
    host: _smtp.host,
    port: _smtp.port,
    secure: _smtp.secure,
    auth: { user: _smtp.user, pass: _smtp.pass },
  });
}

/**
 * Generate a personalized Stripe checkout URL for a member to upgrade to annual membership
 * Creates a Stripe checkout session linked to the member's email and ID
 */
async function generateCheckoutUrl(memberId, memberEmail, memberName, opts = {}) {
  try {
    if (!USE_STRIPE_CHECKOUT_IN_EMAIL) {
      return buildPersonalUpgradeUrl(memberId, memberEmail, null, opts.couponCode || null);
    }

    // Debug: Log Stripe configuration status
    console.log(`[trial-expiry-reminder] Stripe config check: stripeClient=${!!stripeClient}, STRIPE_PRICE_ID=${!!STRIPE_PRICE_ID}, priceId=${STRIPE_PRICE_ID || 'NOT SET'}`);
    
    // If Stripe is configured, create a checkout session directly
    if (stripeClient && STRIPE_PRICE_ID) {
      const session = await stripeClient.checkout.sessions.create({
        customer_email: memberEmail,
        line_items: [
          {
            price: STRIPE_PRICE_ID,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: `${DASHBOARD_URL}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: LOGIN_URL,
        metadata: {
          memberstack_member_id: memberId,
          memberstack_price_id: ANNUAL_MEMBERSHIP_PRICE_ID,
          member_name: memberName || '',
        },
        allow_promotion_codes: true,
      });

      if (session && session.url) {
        console.log(`[trial-expiry-reminder] Generated Stripe checkout URL for member ${memberId}`);
        return session.url;
      }
    }

    // Fallback: Create a link to checkout page that uses Memberstack client-side checkout
    // This page will automatically initiate checkout for the member
    console.warn(`[trial-expiry-reminder] Stripe not fully configured (stripeClient: ${!!stripeClient}, STRIPE_PRICE_ID: ${!!STRIPE_PRICE_ID}), using checkout page for member ${memberId}`);
    return `${abs(PATHS.ACADEMY_CHECKOUT)}?memberId=${encodeURIComponent(memberId)}&priceId=${encodeURIComponent(ANNUAL_MEMBERSHIP_PRICE_ID)}`;
  } catch (error) {
    console.error(`[trial-expiry-reminder] Error generating checkout URL for member ${memberId}:`, error.message);
    // Return fallback URL if checkout generation fails
    return UPGRADE_URL_FALLBACK;
  }
}

function shouldSendEmailFromRequest(req) {
  const v = req.query.sendEmail;
  if (v === undefined || v === null || String(v).trim() === "") return true;
  const s = String(v).toLowerCase().trim();
  if (s === "false" || s === "0" || s === "no" || s === "off") return false;
  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// Email content
// ─────────────────────────────────────────────────────────────────────────
// Kept in this file so the trial reminder copy has a single source of truth
// that mirrors the dashboard upgrade modal (see
// academy-dashboard-squarespace-snippet-v1.html). If you edit wording here,
// also update the modal comparison table so in-app and email stay aligned.

const ACADEMY_ANNUAL_PRICE_GBP = 79;
const SAVE20_DISCOUNT_GBP = 20;
const SAVE20_PRICE_GBP = ACADEMY_ANNUAL_PRICE_GBP - SAVE20_DISCOUNT_GBP; // 59
// SAVE20 goes out at Day +7 and stays live for 7 days inclusive — so the
// offer closes at the end of Day +13, not Day +14. This gives the email
// subject a clean "SAVE20 is yours for 7 more days" on send day, counting
// down 1 per day to "1 more day" on the final send window. Anyone past
// Day +13 rolls into the REWIND20 follow-up sequence (separate webhook)
// or the post-grace template below at full £79 price.
const SAVE20_OFFER_START_DAY_AFTER_EXPIRY = 7;
const SAVE20_OFFER_END_DAY_AFTER_EXPIRY = 13;
const SAVE20_WINDOW_LENGTH_DAYS =
  SAVE20_OFFER_END_DAY_AFTER_EXPIRY - SAVE20_OFFER_START_DAY_AFTER_EXPIRY + 1;

// Fetch a lightweight activity summary for a single member, used to render
// the "Your Academy activity so far" block in the Day -7 reminder email.
// One pull of recent events + one exam-table query; ~100ms typical.
// The login tracker fires 2-3 events per real sign-in (page-load hooks on the
// dashboard, header, and guard snippet all record it). Raw counts massively
// overstate the user's real engagement, so we collapse events that sit within
// the same 30-minute window into a single "session".
function countDistinctLoginSessions(loginEvents) {
  if (!loginEvents || loginEvents.length === 0) return 0;
  const WINDOW_MS = 30 * 60 * 1000;
  const ascending = [...loginEvents].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );
  let sessions = 0;
  let lastTs = 0;
  for (const ev of ascending) {
    const ts = new Date(ev.created_at).getTime();
    if (!lastTs || ts - lastTs > WINDOW_MS) sessions += 1;
    lastTs = ts;
  }
  return sessions;
}

// The 60 Academy "training modules" live under /blog-on-photography/, while
// practice-pack PDFs live under /s/*.pdf and everything else is
// miscellaneous. Split these so the email can tell a trialist "X of 60
// modules opened" and "Y of 30 practice packs used" accurately.
function classifyModulePath(path) {
  if (!path) return "other";
  if (path.startsWith("/blog-on-photography/")) return "module";
  if (path.startsWith("/s/") && path.toLowerCase().endsWith(".pdf")) return "practice_pack";
  return "other";
}

async function fetchMemberActivity(memberId) {
  if (!supabase || !memberId) return null;
  try {
    const since = new Date(Date.now() - 90 * 86400000).toISOString();
    const [eventsResp, examsResp] = await Promise.all([
      supabase
        .from("academy_events")
        .select("event_type, path, title, created_at")
        .eq("member_id", memberId)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase
        .from("module_results_ms")
        .select("module_id, created_at")
        .eq("memberstack_id", memberId)
        .limit(100),
    ]);
    const events = eventsResp?.data || [];
    const exams = examsResp?.data || [];
    const logins = events.filter((e) => e.event_type === "login");
    const moduleOpens = events.filter((e) => e.event_type === "module_open");

    const uniqueModules = new Map();
    const uniquePracticePacks = new Map();
    for (const ev of moduleOpens) {
      const key = ev.title || ev.path;
      if (!key) continue;
      const kind = classifyModulePath(ev.path);
      if (kind === "module" && !uniqueModules.has(key)) uniqueModules.set(key, ev);
      else if (kind === "practice_pack" && !uniquePracticePacks.has(key)) uniquePracticePacks.set(key, ev);
    }

    const uniqueExamIds = new Set(
      exams.map((e) => e.module_id).filter(Boolean)
    );
    return {
      last_login_at: logins[0]?.created_at || null,
      login_count: countDistinctLoginSessions(logins),
      modules_opened_count: uniqueModules.size,
      modules_opened_list: Array.from(uniqueModules.keys()).slice(0, 5),
      practice_packs_count: uniquePracticePacks.size,
      practice_packs_list: Array.from(uniquePracticePacks.keys()).slice(0, 3),
      exams_attempted_count: uniqueExamIds.size,
    };
  } catch (err) {
    console.warn(
      `[trial-expiry-reminder] activity lookup failed for ${memberId}: ${err.message}`
    );
    return null;
  }
}

// Render the markdown activity block that slots into the Day -7 reminder
// under the opening paragraph. Returns an empty string when we have no
// activity data, so the email still reads cleanly in edge cases (e.g. brand
// new member with zero events logged yet, or Supabase transiently slow).
function formatLastLoginLine(activity) {
  if (!activity.last_login_at) return null;
  const when = new Date(activity.last_login_at).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return `- Last signed in: **${when}**`;
}

function formatLoginCountLine(activity) {
  if (!activity.login_count || activity.login_count <= 0) return null;
  const noun = activity.login_count === 1 ? "sign-in" : "sign-ins";
  return `- ${activity.login_count} ${noun} during your trial so far`;
}

function formatModulesLine(activity) {
  if (!activity.modules_opened_count || activity.modules_opened_count <= 0) {
    return "- No training modules opened yet — plenty of room to explore";
  }
  const list = activity.modules_opened_list || [];
  const preview = list.slice(0, 3).join(", ");
  const more = list.length > 3 ? "…" : "";
  const tail = preview ? ` (${preview}${more})` : "";
  return `- **${activity.modules_opened_count} of 60 modules** opened so far${tail}`;
}

function formatPracticePacksLine(activity) {
  const count = activity.practice_packs_count;
  if (typeof count !== "number" || count <= 0) return null;
  return `- **${count} of 30 practice packs** used so far`;
}

function formatExamsLine(activity) {
  if (activity.exams_attempted_count > 0) {
    return `- **${activity.exams_attempted_count} of 15 exams** attempted so far`;
  }
  return "- No exams attempted yet — each one is short and comes with its own certificate";
}

function formatActivityBlock(activity) {
  if (!activity) return "";
  const lines = [
    formatLastLoginLine(activity),
    formatLoginCountLine(activity),
    formatModulesLine(activity),
    formatPracticePacksLine(activity),
    formatExamsLine(activity),
  ].filter(Boolean);
  if (!lines.length) return "";
  return `\n**Your Academy activity so far**\n\n${lines.join("\n")}\n`;
}

const FEATURE_BULLETS = [
  "**60 training modules** — in-depth articles with practical examples, graphics and example images across settings, composition, gear, genres and post-processing",
  "**35 one-page field checklists** — print-ready PDFs for every shoot scenario",
  "**30 practice packs** — self-paced assignments built around Alan's frameworks and guidance",
  "**15 exams with downloadable certificates** — individual pass certificates with score details, plus a master certificate once you complete them all",
  "**741-page searchable eBook** — every module in a printable PDF, yours for life",
  "**Applied Learning Library** — 22+ scenario-based guides across portraits, product, landscape, close-up and more (expanding monthly)",
  "**Pro photographer toolkit** — exposure calculator, print size calculator, style quiz, Hue test",
  "**Robo-Ranger AI assistant** — on-demand answers on technique, gear and Academy content",
  "**Direct messaging & Q&A with Alan** — message Alan with questions and join the live Q&A sessions"
];

function renderFeatureList() {
  return FEATURE_BULLETS.map((b) => "- " + b).join("\n");
}

// SAVE20 is only valid from Day +7 to Day +14 after trial end. This mirrors
// /api/academy/trial-status + /api/stripe/create-upgrade-checkout so the
// email, dashboard modal and Stripe Checkout always agree. `daysLeft` is
// the number of days remaining in the offer (inclusive of today), used
// purely for email copy ("SAVE20 is yours for N more day(s)").
function computeSave20State(daysUntilExpiry) {
  if (daysUntilExpiry >= 0) return { eligible: false, daysLeft: 0 };
  const daysSince = Math.abs(daysUntilExpiry);
  if (daysSince < SAVE20_OFFER_START_DAY_AFTER_EXPIRY) {
    return { eligible: false, daysLeft: 0 };
  }
  if (daysSince > SAVE20_OFFER_END_DAY_AFTER_EXPIRY) {
    return { eligible: false, daysLeft: 0 };
  }
  const daysLeft = SAVE20_OFFER_END_DAY_AFTER_EXPIRY - daysSince + 1;
  return { eligible: true, daysLeft };
}

function buildSoftReminderEmail(member, expiryDateStr, upgradeUrl, daysUntilExpiry) {
  const subject = "Your Academy trial — a gentle heads-up";
  const body = `
Hi ${member.name || "there"},

Just a friendly heads-up that your trial with the **Alan Ranger Photography Academy** will end on **${expiryDateStr}** (${daysUntilExpiry} days from now).

If you'd like to carry on learning, you can upgrade to full annual membership at any time for **£${ACADEMY_ANNUAL_PRICE_GBP}/year** — less than a single coffee a week — and everything you've already built (progress, bookmarks, notes, quiz scores) stays on your account.

**A quick reminder of what's in your trial (and what annual membership keeps unlocked):**

${renderFeatureList()}

**Upgrade in one click**

Log back in and you'll see a quick upgrade option on your Academy dashboard:

${upgradeUrl}

No pressure — your trial keeps running either way. Any questions, just reply to this email.

Best regards,
Alan Ranger
Alan Ranger Photography Academy
  `.trim();
  return { subject, body };
}

function buildSevenDayReminderEmail(member, expiryDateStr, upgradeUrl, activity) {
  const subject = "You're Halfway Through Your Free Trial — 7 Days Left";
  const firstName = (member.name || "").split(" ")[0] || "there";
  const activityBlock = formatActivityBlock(activity);
  const body = `
Hi ${firstName},

You're halfway through your 14-day free trial of the **Alan Ranger Photography Academy** — **7 days to go**. This is the point where most members go from browsing to actually applying something, so the next week is where the Academy really starts to pay back the time you've put in.
${activityBlock}
**A suggested plan for your next 7 days**

1. **Read the four foundation modules** — Exposure Triangle, Aperture, Shutter Speed, and ISO. Together they unlock nearly every decision you'll make with your camera.
2. **Take the four matching exams** — they're quick, and they turn "I've read it" into "I know it", with a pass certificate for each.
3. **Try practice packs 7, 8, 9 and 10** — small structured shooting assignments that move the foundation skills from theory into your camera bag.
4. **Pick one field checklist** and take it on your next shoot — the value usually lands on the first real outing you use one.
5. **Ask one question** — drop something in Q&A or throw it at Robo-Ranger. Members who engage here tend to progress fastest.

**What Academy members have gone on to do**

Members who've stayed have gone on to **win photography competitions**, pick up **paid photography work** as side hustles or small businesses, earn **professional qualifications** like RPS Licentiate, and — most commonly of all — simply enjoy their cameras far more, coming home with photos they're genuinely proud of rather than feeling lost in settings and menus.

**Want to lock in annual access now?**

Full annual membership is **£${ACADEMY_ANNUAL_PRICE_GBP}/year** — that's less than a single coffee a week — and everything you've already built (progress, bookmarks, notes, quiz scores) stays on your account.

Click the personal link below and we'll take you straight to your Academy dashboard. If your session has expired, your email address will be pre-filled on the login screen, so all you need is your password:

${upgradeUrl}

Your trial expires on **${expiryDateStr}**. Whenever you're ready — and any questions, just reply to this email.

Best regards,
Alan Ranger
Alan Ranger Photography Academy
https://www.alanranger.com/online-photography-course
  `.trim();
  return { subject, body };
}

const MEMBERS_ONLY_BULLETS = [
  "**30 Assignment Practice Packs** — step-by-step field exercises built around Alan's frameworks",
  "**35 One-page Field Checklists** — print-ready PDFs for every shoot scenario",
  "**741-page Searchable eBook** — every module in one printable PDF, yours for life",
  "**Caring for Your Assets guides** — backup routines, sensor cleaning, camera maintenance",
  "**Applied Learning Library** — 22+ scenario-based guides (portraits, product, property, landscape, close-up & food) — expanding monthly",
  "**Royal Photographic Society Accreditation pathway** — 10-module route towards a formal qualification"
];

const MEMBERS_ONLY_FUTURE_LINE =
  "**All new modules, new exams and new features** released each month — included for the life of your membership, at no extra cost";

function renderMembersOnlyList() {
  return [...MEMBERS_ONLY_BULLETS, MEMBERS_ONLY_FUTURE_LINE]
    .map((b) => "- " + b)
    .join("\n");
}

const FINAL_DAY_QUICK_WINS = [
  "**Take one exam** — 10 minutes each, and you walk away with a pass certificate whether you upgrade or not.",
  "**Download one field checklist** — the one-page PDFs are yours to keep and will come on every shoot with you.",
  "**Ask Robo-Ranger one question** — on gear, technique or next steps. Members tell us this is the moment it clicks how much time it saves them."
];

function renderFinalDayQuickWins() {
  return FINAL_DAY_QUICK_WINS.map((step, i) => `${i + 1}. ${step}`).join("\n");
}

function buildFinalDayReminderEmail(member, expiryDateStr, upgradeUrl, activity) {
  const subject = "Your Academy trial ends tomorrow — keep everything you've built";
  const activityBlock = formatActivityBlock(activity);
  const firstName = member.name ? member.name.split(" ")[0] : "there";
  const body = `
Hi ${firstName},

Your 14-day free trial of the **Alan Ranger Photography Academy** ends **tomorrow (${expiryDateStr})**. After that, the modules, practice packs, exams and Robo-Ranger access pause — but your account stays put, with everything you've built still on it.
${activityBlock}
**Three quick wins before it ends**

${renderFinalDayQuickWins()}

**Members-only resources you keep for the full year**

${renderMembersOnlyList()}

**And everything else in the Academy continues too:**

${renderFeatureList()}

**Lock it in before tomorrow**

Full annual membership is **£${ACADEMY_ANNUAL_PRICE_GBP}/year** — less than a single coffee a week — and everything you've already built (progress, bookmarks, notes, quiz scores) stays on your account.

Click the personal link below and we'll take you straight to your Academy dashboard. If your session has expired, your email address will be pre-filled on the login screen, so all you need is your password.

${upgradeUrl}

Your trial expires on **${expiryDateStr}**. Whenever you're ready — and any questions, just reply to this email.

Best regards,
Alan Ranger
Alan Ranger Photography Academy
https://www.alanranger.com/online-photography-course
  `.trim();
  return { subject, body };
}

// "Suggested re-entry actions" for the Day +7 SAVE20 email. Mirrors the
// Day -1 quick-wins block but tuned for members who've just lost access,
// giving them the fastest path back to "I'm using this again".
const SAVE20_QUICK_WINS = [
  "**Jump back into the module you last opened** — pick up where you left off, no hunting required.",
  "**Download one field checklist** — the one-page PDFs are yours to take on your next shoot.",
  "**Take the first 10-minute exam** — short, focused, with a pass certificate to show for it."
];

function renderSave20QuickWins() {
  return SAVE20_QUICK_WINS.map((step, i) => `${i + 1}. ${step}`).join("\n");
}

function buildExpiredWithCouponEmail(member, expiryDateStr, upgradeUrl, daysLeftInGrace, activity) {
  const daysWord = daysLeftInGrace === 1 ? "day" : "days";
  // Body-friendly phrase used inline in sentences like "for the next 7 days
  // the code SAVE20 takes…". No trailing "left" — that reads awkwardly when
  // slotted into prose (e.g. "for the next 7 days left the code" → wrong).
  const daysLeftPhrase = `**${daysLeftInGrace} ${daysWord}**`;
  const subject = `Your Academy trial ended — SAVE20 is yours for ${daysLeftInGrace} more ${daysWord}`;
  const firstName = (member.name || "").split(" ")[0] || "there";
  const activityBlock = formatActivityBlock(activity);
  const body = `
Hi ${firstName},

Your 14-day free trial of the **Alan Ranger Photography Academy** ended on **${expiryDateStr}**, so full access has now paused — but your account is still here with everything you'd built on it.
${activityBlock}
**Here's an offer to pick up where you left off**

Upgrade to full annual membership for **£${ACADEMY_ANNUAL_PRICE_GBP}/year**, and for the next ${daysLeftPhrase} the code **SAVE20** takes **£${SAVE20_DISCOUNT_GBP} off your first year** — bringing it down to just **£${SAVE20_PRICE_GBP}**. That's less than a single coffee a week for the whole year.

**Three quick wins the moment you're back in**

${renderSave20QuickWins()}

**Members-only resources you keep for the full year**

${renderMembersOnlyList()}

**And everything else in the Academy unlocks again:**

${renderFeatureList()}

**Upgrade in one click**

Click the personal link below and we'll take you straight to your Academy dashboard, with **SAVE20 already applied** in the upgrade modal. No codes to type in, no separate checkout page. If your session has expired, your email address will be pre-filled on the login screen, so all you need is your password.

${upgradeUrl}

SAVE20 only runs for ${daysLeftPhrase} from today — after that the discount closes and annual membership returns to full price at £${ACADEMY_ANNUAL_PRICE_GBP}.

Any questions, just reply to this email.

Best regards,
Alan Ranger
Alan Ranger Photography Academy
https://www.alanranger.com/online-photography-course
  `.trim();
  return { subject, body };
}

function buildExpiredNoCouponEmail(member, expiryDateStr, upgradeUrl) {
  const subject = "Your Academy trial has ended — come back any time";
  const body = `
Hi ${member.name || "there"},

Your trial of the **Alan Ranger Photography Academy** ended on **${expiryDateStr}**, and the SAVE20 grace-period discount has now closed.

If you'd still like to continue, annual membership is available at the standard rate of **£${ACADEMY_ANNUAL_PRICE_GBP}/year** — and everything you built during your trial (progress, bookmarks, notes, quiz scores) is still on your account, ready to pick up where you left off.

**What full annual membership keeps unlocked:**

${renderFeatureList()}

**Upgrade whenever you're ready**

Log back into your Academy dashboard and you'll see a quick upgrade option:

${upgradeUrl}

Any questions, just reply to this email.

Best regards,
Alan Ranger
Alan Ranger Photography Academy
  `.trim();
  return { subject, body };
}

function buildExpiredEmail(member, expiryDateStr, upgradeUrl, daysUntilExpiry, activity) {
  const coupon = computeSave20State(daysUntilExpiry);
  if (coupon.eligible) {
    return buildExpiredWithCouponEmail(member, expiryDateStr, upgradeUrl, coupon.daysLeft, activity);
  }
  return buildExpiredNoCouponEmail(member, expiryDateStr, upgradeUrl);
}

// Pick the template using the caller's *intent* first (the `daysAhead` value
// Zapier sent in) and fall back to the member's computed `daysUntilExpiry`
// only when the caller did not express an intent. The fetcher window can
// catch members at N-1, N or N+1 days-until-expiry for a given `daysAhead=N`
// request, so trusting the intent keeps each Zap stage locked to its
// dedicated template (Day -7 reminder, Day -1 final day, etc).
function selectTemplateStage(templateDaysAhead, daysUntilExpiry) {
  const stage = typeof templateDaysAhead === "number" && !Number.isNaN(templateDaysAhead)
    ? templateDaysAhead
    : daysUntilExpiry;
  return stage;
}

// Map the numeric stage (templateDaysAhead / computed daysUntilExpiry) to a
// canonical stage_key that academy_email_templates can override. Returns null
// for non-canonical stages (soft reminders, post-SAVE20 no-coupon emails) —
// those keep using the inline builders because they're only reached from
// legacy Zapier invocations, not the canonical cron schedule.
function resolveTrialStageKey(stage, couponState) {
  if (stage === 7) return STAGE_KEYS.DAY_MINUS_7;
  if (stage === 1) return STAGE_KEYS.DAY_MINUS_1;
  if (stage < 0 && couponState?.eligible) return STAGE_KEYS.DAY_PLUS_7;
  return null;
}

async function buildTrialMergeVars({ member, daysUntilExpiry, expiryDateStr, upgradeUrl, activity, couponState, stageKey }) {
  const firstName = (member.name || "").split(" ")[0] || "there";
  const daysLeft = couponState?.eligible ? couponState.daysLeft : 0;
  const daysWord = daysLeft === 1 ? "day" : "days";
  let snapshot = null;
  if (supabase && member.member_id) {
    try {
      snapshot = await buildMemberEmailSnapshot(supabase, member.member_id);
    } catch (err) {
      console.warn("[trial-expiry-reminder] snapshot build failed:", err.message);
    }
  }
  const fallbackMeta = getFoundationModuleMeta(FOUNDATION_MODULE_PATHS[0]);
  let monthlyOfferEnabled = false;
  if (supabase) {
    try {
      monthlyOfferEnabled = await readMonthlyOfferEnabled(supabase);
    } catch (_err) {
      monthlyOfferEnabled = false;
    }
  }
  const monthlyUrl = monthlyCheckoutUrl(member.member_id, member.email);
  const monthlyOfferBlock = buildMonthlyOfferBlock({
    enabled: monthlyOfferEnabled,
    checkoutUrl: monthlyUrl,
  });
  return {
    firstName,
    fullName: member.name || "there",
    expiryDate: expiryDateStr,
    upgradeUrl,
    monthlyCheckoutUrl: monthlyUrl,
    activityBlock: formatActivityBlock(activity),
    daysUntilExpiry,
    daysLeft,
    daysWord,
    daysLeftPhrase: daysLeft > 0 ? `**${daysLeft} ${daysWord}**` : "",
    annualPriceGbp: ACADEMY_ANNUAL_PRICE_GBP,
    save20PriceGbp: SAVE20_PRICE_GBP,
    save20DiscountGbp: SAVE20_DISCOUNT_GBP,
    couponCode: couponForLifecycleStage(stageKey) || "",
    modulesOpened: snapshot?.modulesOpened ?? 0,
    modulesToNextBadge: snapshot?.modulesToNextBadge ?? 0,
    examsToNextBadge: snapshot?.examsToNextBadge ?? 0,
    activeDaysToNextBadge: snapshot?.activeDaysToNextBadge ?? 0,
    badgeGapPhrase: snapshot?.badgeGapPhrase,
    nextBadge: snapshot?.nextBadge || "Foundation",
    nextModuleLabel: snapshot?.nextModuleLabel || fallbackMeta.label,
    dashboardUrl: DASHBOARD_URL,
    monthlyGbp: PRICING.monthlyGbp,
    monthlyOfferBlock,
  };
}

// Inline fallback path preserved for non-canonical stages and for DB-lookup
// failures. Canonical stages (Day -7 / -1 / +7 SAVE20) route through the
// template renderer so academy_email_templates overrides take effect.
function buildInlineTrialEmail(stage, member, expiryDateStr, upgradeUrl, activity) {
  if (stage < 0) return buildExpiredEmail(member, expiryDateStr, upgradeUrl, stage, activity);
  if (stage === 1) return buildFinalDayReminderEmail(member, expiryDateStr, upgradeUrl, activity);
  if (stage === 7) return buildSevenDayReminderEmail(member, expiryDateStr, upgradeUrl, activity);
  return buildSoftReminderEmail(member, expiryDateStr, upgradeUrl, stage);
}

async function buildEmailContent(member, daysUntilExpiry, expiryDateStr, upgradeUrl, activity, templateDaysAhead) {
  const stage = selectTemplateStage(templateDaysAhead, daysUntilExpiry);
  const couponState = stage < 0 ? computeSave20State(daysUntilExpiry) : null;
  const stageKey = resolveTrialStageKey(stage, couponState);
  if (stageKey) {
    try {
      const vars = await buildTrialMergeVars({
        member, daysUntilExpiry, expiryDateStr, upgradeUrl, activity, couponState, stageKey,
      });
      const rendered = await renderStageEmail(supabase, stageKey, vars);
      if (rendered?.subject && rendered?.body) return rendered;
    } catch (err) {
      console.warn(`[trial-expiry-reminder] template render failed for ${stageKey}, falling back to inline:`, err.message);
    }
  }
  return buildInlineTrialEmail(stage, member, expiryDateStr, upgradeUrl, activity);
}

async function sendTrialExpiryReminder(member, daysUntilExpiry, options) {
  const sendEmail = options?.sendEmail !== false;
  const templateDaysAhead = options?.templateDaysAhead;

  // Format expiry date nicely
  const expiryDate = member.trial_expiry_date 
    ? new Date(member.trial_expiry_date).toLocaleDateString('en-GB', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      })
    : 'soon';

  const effectiveDays = Number.isFinite(options?.templateDaysAhead)
    ? options.templateDaysAhead
    : daysUntilExpiry;
  const stageKey = stageKeyForTrialReminder(effectiveDays);
  const couponCode = couponForLifecycleStage(stageKey);
  const checkoutUrl = await generateCheckoutUrl(member.member_id, member.email, member.name, {
    couponCode,
    windowDays: 7,
  });

  // Pull lightweight activity summary for templates that render a personal
  // block (currently only the Day -7 mid-trial reminder). Failures fall back
  // to an empty block so the email still looks clean.
  const activity = await fetchMemberActivity(member.member_id);

  // Build email content from the shared template helpers so all four
  // templates (soft/7-day/final-day/expired) stay aligned with the dashboard
  // modal copy. See FEATURE_BULLETS and computeSave20State above. We do this
  // BEFORE the dry-run return so the /academy/admin/emails tab can render a
  // full preview without actually sending.
  const content = await buildEmailContent(member, daysUntilExpiry, expiryDate, checkoutUrl, activity, templateDaysAhead);
  const preview = {
    subject: content.subject,
    body: content.body,
    html: htmlFromMarkdown(content.body),
  };

  if (stageKey && member.member_id && supabase && sendEmail) {
    const alreadySent = await memberAlreadySent(supabase, member.member_id, stageKey);
    if (alreadySent) {
      return {
        sent: false,
        skipped: true,
        reason: "already_sent",
        stage_key: stageKey,
        preview,
      };
    }
  }

  if (!sendEmail) {
    return { sent: false, skipped: true, upgrade_url: checkoutUrl, activity, preview, stage_key: stageKey };
  }

  if (isProtectedAccount({ email: member.email, memberId: member.member_id })) {
    return { sent: false, skipped: true, reason: "internal_test_account", preview, stage_key: stageKey };
  }

  if (!emailTransporter) {
    console.warn("[trial-expiry-reminder] Email not configured - skipping email send");
    return { sent: false, error: "Email not configured", upgrade_url: checkoutUrl, preview, stage_key: stageKey };
  }

  const emailSubject = content.subject;
  const emailBody = content.body;

  try {
    // Must see the primary recipient in SMTP accepted[] — messageId alone is
    // generated locally and does not prove Gmail took the message.
    const info = await sendLifecycleMail({
      to: member.email,
      subject: emailSubject,
      bodyMd: emailBody,
      bcc: LIFECYCLE_BCC,
      memberId: member.member_id,
    });
    if (info?.suppressed) {
      return { sent: false, skipped: true, reason: info.reason, preview, stage_key: stageKey };
    }

    console.log(
      `[trial-expiry-reminder] Email sent to ${member.email}: ${info.messageId}`
      + ` accepted=${JSON.stringify(info.accepted)} response=${info.response}`
      + ` delivery=${info.deliveryStatus}`
    );
    if (stageKey && member.member_id) {
      await logEmailEvent(supabase, {
        member_id: member.member_id,
        email: member.email,
        stage_key: stageKey,
        status: "sent",
        messageId: info.messageId,
        subject: emailSubject,
        dryRun: false,
        deliveryStatus: info.deliveryStatus,
        eventDetail: `${info.deliveryStatus} accepted=${info.accepted.join(",")} response=${info.response}`,
      });
    }
    return {
      sent: true,
      messageId: info.messageId,
      stage_key: stageKey,
      deliveryStatus: info.deliveryStatus,
      gmailVerified: !!info.gmailVerified,
    };
  } catch (error) {
    console.error(`[trial-expiry-reminder] Error sending email to ${member.email}:`, error.message);
    if (stageKey && member.member_id) {
      await logEmailEvent(supabase, {
        member_id: member.member_id,
        email: member.email,
        stage_key: stageKey,
        status: "failed",
        messageId: error?.smtp?.messageId || null,
        error: error.message,
        subject: emailSubject,
        dryRun: false,
        deliveryStatus: error?.deliveryStatus || "smtp_fail",
        eventDetail: error?.smtp
          ? `smtp_fail accepted=${JSON.stringify(error.smtp.accepted)} rejected=${JSON.stringify(error.smtp.rejected)}`
          : null,
      });
    }
    return { sent: false, error: error.message, stage_key: stageKey };
  }
}

async function getMembersWithExpiringTrials(daysAhead) {
  if (!supabase) {
    throw new Error("Supabase client not configured");
  }
  const expiringMembers = [];
  const now = new Date();
  const targetDate = new Date(now);
  targetDate.setDate(now.getDate() + daysAhead);
  
  // Set to end of target day (23:59:59)
  targetDate.setHours(23, 59, 59, 999);
  
  // Also set start of target day (00:00:00) for range
  const targetDateStart = new Date(targetDate);
  targetDateStart.setHours(0, 0, 0, 0);

  // Determine if we're looking for expired trials (negative daysAhead)
  const isExpiredSearch = daysAhead < 0;
  const daysDescription = isExpiredSearch 
    ? `${Math.abs(daysAhead)} day(s) ago` 
    : `${daysAhead} day(s) ahead`;

  try {
    // Use Supabase cache as primary source (it has expiry_date in plan_summary)
    // This is more reliable than Memberstack API which may have different structure
    console.log(`[trial-expiry-reminder] Fetching members from Supabase cache (looking for trials ${isExpiredSearch ? 'expired' : 'expiring'} ${daysDescription})...`);
    console.log(`[trial-expiry-reminder] Date range: ${targetDateStart.toISOString()} to ${targetDate.toISOString()}`);
    
    const { data: cachedMembers, error: cacheError } = await supabase
      .from('ms_members_cache')
      .select('member_id, email, name, plan_summary, created_at')
      .not('plan_summary', 'is', null);
    
    if (cacheError) {
      console.error("[trial-expiry-reminder] Error fetching from Supabase:", cacheError);
    } else {
      console.log(`[trial-expiry-reminder] Found ${cachedMembers?.length || 0} members in Supabase cache`);
      
      let trialsChecked = 0;
      let trialsWithExpiry = 0;
      
      // Filter for trials expiring in target timeframe
      for (const member of cachedMembers || []) {
        const email = member.email || "";
        const memberId = member.member_id;
        const name = member.name || "N/A";
        const planSummary = member.plan_summary || {};
        
        // Check if member has a trial plan (active or expired)
        const status = (planSummary.status || "").toUpperCase();
        const planType = planSummary.plan_type || "";
        const isTrial = planType === "trial" || 
                       (planSummary.plan_id && planSummary.plan_id.includes("trial")) ||
                       (planSummary.payment_mode === "ONETIME" && planSummary.expiry_date);
        
        // For expired search, include EXPIRED/INACTIVE status; for future search, only ACTIVE/TRIALING
        const validStatus = isExpiredSearch
          ? (status === "EXPIRED" || status === "INACTIVE" || status === "CANCELLED" || status === "ACTIVE" || status === "TRIALING")
          : (status === "ACTIVE" || status === "TRIALING");
        
        if (isTrial && validStatus && email) {
          trialsChecked++;
          
          if (planSummary.expiry_date) {
            trialsWithExpiry++;
            try {
              const expiryDate = new Date(planSummary.expiry_date);
              
              if (!isNaN(expiryDate.getTime())) {
                const daysUntilExpiry = Math.ceil((expiryDate - now) / (1000 * 60 * 60 * 24));
                
                // Check if expiry date falls within our target day range
                // For expired search, also verify the trial has actually expired (expiryDate < now)
                const isInDateRange = expiryDate >= targetDateStart && expiryDate <= targetDate;
                const isActuallyExpired = isExpiredSearch ? (expiryDate < now) : true;
                
                if (isInDateRange && isActuallyExpired) {
                  expiringMembers.push({
                    member_id: memberId,
                    email: email,
                    name: name,
                    trial_expiry_date: planSummary.expiry_date,
                    days_until_expiry: daysUntilExpiry,
                    plan_id: planSummary.plan_id || null,
                    plan_name: planSummary.plan_name || "Academy Trial" || null
                  });
                  
                  const action = isExpiredSearch ? 'expired' : 'expiring';
                  console.log(`[trial-expiry-reminder] ✅ Found ${action} trial: ${email} (${action} ${expiryDate.toISOString().split('T')[0]}, ${daysUntilExpiry} days)`);
                } else {
                  // Debug: Log trials that don't match (for troubleshooting)
                  if (daysUntilExpiry > 0 && daysUntilExpiry <= daysAhead + 5) {
                    console.log(`[trial-expiry-reminder] ℹ️ Member ${email} trial expires in ${daysUntilExpiry} days (expires ${expiryDate.toISOString().split('T')[0]}, target range: ${targetDateStart.toISOString().split('T')[0]} to ${targetDate.toISOString().split('T')[0]})`);
                  }
                }
              } else {
                console.log(`[trial-expiry-reminder] ⚠️ Member ${email} has invalid expiry date: ${planSummary.expiry_date}`);
              }
            } catch (dateError) {
              console.log(`[trial-expiry-reminder] ⚠️ Member ${email} error parsing expiry date: ${planSummary.expiry_date} - ${dateError.message}`);
            }
          } else {
            console.log(`[trial-expiry-reminder] ⚠️ Member ${email} has trial but no expiry_date in plan_summary`);
          }
        }
      }
      
      console.log(`[trial-expiry-reminder] Checked ${trialsChecked} trial members, ${trialsWithExpiry} had expiry dates`);
    }

    const optedIds = new Set();
    if (expiringMembers.length) {
      const ids = expiringMembers.map((m) => m.member_id).filter(Boolean);
      const { data: opted } = await supabase
        .from("academy_trial_history")
        .select("member_id")
        .in("member_id", ids)
        .eq("reengagement_opted_out", true);
      (opted || []).forEach((r) => optedIds.add(r.member_id));
      const { data: soft } = await supabase
        .from("academy_soft_optin")
        .select("member_id")
        .in("member_id", ids)
        .eq("academy_soft_optin", false);
      (soft || []).forEach((r) => optedIds.add(r.member_id));
    }
    if (optedIds.size) {
      const before = expiringMembers.length;
      for (let i = expiringMembers.length - 1; i >= 0; i--) {
        if (optedIds.has(expiringMembers[i].member_id)) expiringMembers.splice(i, 1);
      }
      console.log(`[trial-expiry-reminder] Skipped ${before - expiringMembers.length} opted-out member(s)`);
    }

    // Fallback: Also check Memberstack API if Supabase didn't find enough
    // This helps catch any members not yet synced to Supabase
    if (expiringMembers.length === 0) {
      console.log(`[trial-expiry-reminder] No expiring trials found in Supabase, checking Memberstack API as fallback...`);
      
      const memberstackMembers = [];
      let after = null;
      const limit = 100;
      let totalFetched = 0;

      while (true) {
        try {
          const params = { limit };
          if (after) params.after = after;

          const { data: members, error: listError } = await memberstack.members.list(params);

          if (listError) {
            console.error("[trial-expiry-reminder] Error listing members:", listError);
            break;
          }

          if (!members || members.length === 0) {
            break;
          }

          memberstackMembers.push(...members);
          totalFetched += members.length;
          console.log(`[trial-expiry-reminder] Fetched ${totalFetched} members from Memberstack...`);

          if (members.length < limit) {
            break;
          }

          after = members[members.length - 1]?.id || null;
          if (!after) break;
        } catch (error) {
          console.error("[trial-expiry-reminder] Error fetching from Memberstack:", error.message);
          break;
        }
      }

      console.log(`[trial-expiry-reminder] Found ${memberstackMembers.length} total members in Memberstack`);

      // Check Memberstack API for trials (with debug logging)
      for (const member of memberstackMembers) {
        const email = member.auth?.email || member.email || "";
        const memberId = member.id;
        const name = member.name || "N/A";
        
        // Check if member has an active TRIALING plan
        let trialPlan = null;
        let hasTrialPlan = false;
        
        if (member.planConnections && Array.isArray(member.planConnections)) {
          trialPlan = member.planConnections.find(plan => {
            const status = (plan?.status || plan.status || "").toUpperCase();
            return status === "TRIALING";
          });
          hasTrialPlan = !!trialPlan;
        }
        
        if (hasTrialPlan && trialPlan && email) {
          // Check trial expiry date from Memberstack API
          const expiryDateStr = trialPlan.expiry_date || 
                               trialPlan.current_period_end || 
                               trialPlan.expires_at || 
                               trialPlan.endDate ||
                               trialPlan.end_date ||
                               (trialPlan.plan && trialPlan.plan.expiry_date) ||
                               (trialPlan.plan && trialPlan.plan.current_period_end);
          
          // Debug: Log the trial plan structure to understand what fields are available
          if (!expiryDateStr) {
            console.log(`[trial-expiry-reminder] ⚠️ Member ${email} has trial plan but no expiry date found. Plan structure:`, JSON.stringify(trialPlan, null, 2));
          }
          
          if (expiryDateStr) {
            const expiryDate = new Date(expiryDateStr);
            
            if (isNaN(expiryDate.getTime())) {
              console.log(`[trial-expiry-reminder] ⚠️ Member ${email} has invalid expiry date: ${expiryDateStr}`);
            } else {
              // Check if expiry date falls within our target day (within the day range)
              if (expiryDate >= targetDateStart && expiryDate <= targetDate) {
                const daysUntilExpiry = Math.ceil((expiryDate - now) / (1000 * 60 * 60 * 24));
                
                // Only add if not already found in Supabase
                if (!expiringMembers.find(m => m.email === email)) {
                  expiringMembers.push({
                    member_id: memberId,
                    email: email,
                    name: name,
                    trial_expiry_date: expiryDateStr,
                    days_until_expiry: daysUntilExpiry,
                    plan_id: trialPlan.plan_id || trialPlan.id || null,
                    plan_name: trialPlan.plan_name || "Academy Trial" || null
                  });
                  
                  console.log(`[trial-expiry-reminder] ✅ Found expiring trial (Memberstack): ${email} (expires ${expiryDate.toISOString().split('T')[0]}, ${daysUntilExpiry} days)`);
                }
              }
            }
          }
        }
      }
    }

    console.log(`[trial-expiry-reminder] Found ${expiringMembers.length} members with trials expiring in ${daysAhead} days`);
    return expiringMembers;

  } catch (error) {
    console.error("[trial-expiry-reminder] Fatal error:", error);
    throw error;
  }
}

// Returns true when "now" falls in the 09:00 hour in Europe/London,
// regardless of BST/GMT. Used to gate Vercel Cron invocations that fire at
// both 08:00 and 09:00 UTC so that exactly one of the two actually sends.
function isNineAmLondon() {
  const hourStr = new Date().toLocaleString("en-GB", {
    timeZone: "Europe/London",
    hour: "numeric",
    hour12: false,
  });
  return Number.parseInt(hourStr, 10) === 9;
}

const { authorizeSideEffect } = require("../../lib/adminSideEffectAuth");

/** @returns {"ok"|"unauthorized"} — fail closed; no open/compat branch. */
function isRequestAuthorized(req) {
  return authorizeSideEffect(req).ok ? "ok" : "unauthorized";
}

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const authResult = isRequestAuthorized(req);
  if (authResult === "unauthorized") {
    console.log("[trial-expiry-reminder] Unauthorized request");
    return res.status(401).json({ error: "Unauthorized" });
  }

  const doSendEmail = shouldSendEmailFromRequest(req);
  const adminTestEmail = req.query.testEmail;
  const isSingleRecipientTest =
    adminTestEmail !== undefined &&
    adminTestEmail !== null &&
    String(adminTestEmail).trim() !== "";

  // Bulk scheduled sends only at 09:00 Europe/London (see vercel.json dual UTC).
  if (doSendEmail && !isSingleRecipientTest && !isNineAmLondon()) {
    const londonHour = new Date().toLocaleString("en-GB", {
      timeZone: "Europe/London",
      hour: "numeric",
      hour12: false,
    });
    console.log(
      `[trial-expiry-reminder] Bulk send skipped — London hour is ${londonHour}, not 9 (live sends only run 09:00 Europe/London)`
    );
    return res.status(200).json({
      success: true,
      skipped: true,
      reason: "outside_london_nine_am_window",
      london_hour: Number.parseInt(londonHour, 10),
      timestamp: new Date().toISOString(),
    });
  }

  try {
    if (!supabase) {
      return res.status(500).json({
        success: false,
        error:
          "Supabase not configured: set SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) in Vercel, then redeploy.",
        timestamp: new Date().toISOString()
      });
    }

    // Get daysAhead from query parameter (default: 7)
    // Negative values are allowed for expired notifications (e.g., -1 for 1 day after expiry)
    const daysAhead = parseInt(req.query.daysAhead || "7", 10);
    
    if (isNaN(daysAhead)) {
      return res.status(400).json({ 
        success: false,
        error: "Invalid daysAhead parameter. Must be a number (positive for future expiry, negative for past expiry).",
        timestamp: new Date().toISOString()
      });
    }

    console.log(
      `[trial-expiry-reminder] Request received at ${new Date().toISOString()} (daysAhead: ${daysAhead}, sendEmail: ${doSendEmail})`
    );

    // Check if Memberstack key is configured
    if (!MEMBERSTACK_SECRET_KEY) {
      console.error("[trial-expiry-reminder] MEMBERSTACK_SECRET_KEY not configured");
      return res.status(500).json({
        success: false,
        error: "MEMBERSTACK_SECRET_KEY not configured",
        timestamp: new Date().toISOString()
      });
    }

    // TEST MODE: If testEmail query parameter is provided, send test email to that address
    if (isSingleRecipientTest) {
      const testEmail = String(adminTestEmail).trim();
      console.log(`[trial-expiry-reminder] TEST MODE: Sending test email to ${testEmail}`);
      
      // Fetch member data from Supabase
      const { data: testMember, error: testError } = await supabase
        .from('ms_members_cache')
        .select('member_id, email, name, plan_summary')
        .eq('email', testEmail)
        .single();
      
      if (testError || !testMember) {
        return res.status(400).json({
          success: false,
          error: `Test email ${testEmail} not found in database`,
          timestamp: new Date().toISOString()
        });
      }
      
      // Get expiry date from plan_summary
      const planSummary = testMember.plan_summary || {};
      const expiryDateStr = planSummary.expiry_date;
      const now = new Date();
      const realExpiryDate = expiryDateStr ? new Date(expiryDateStr) : new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // Default to 7 days if not found
      const realDaysUntilExpiry = Math.ceil((realExpiryDate - now) / (1000 * 60 * 60 * 24));

      // Allow the caller to preview any stage's email by overriding the days
      // count, e.g. `forceDaysUntilExpiry=7` for the mid-trial reminder or
      // `forceDaysUntilExpiry=-3` for the SAVE20 day-3 email. When set, we
      // also synthesise a matching expiry_date so the email body reads
      // correctly. Without the override the real plan data is used.
      const forceRaw = req.query.forceDaysUntilExpiry;
      const forced = forceRaw !== undefined && forceRaw !== null && String(forceRaw).trim() !== ""
        ? parseInt(forceRaw, 10)
        : null;
      const useForced = forced !== null && !Number.isNaN(forced);
      const daysUntilExpiry = useForced ? forced : realDaysUntilExpiry;
      const effectiveExpiryDate = useForced
        ? new Date(now.getTime() + forced * 24 * 60 * 60 * 1000)
        : realExpiryDate;

      const testMemberObj = {
        member_id: testMember.member_id,
        email: testMember.email,
        name: testMember.name || "Test User",
        trial_expiry_date: (useForced ? effectiveExpiryDate.toISOString() : expiryDateStr) || effectiveExpiryDate.toISOString(),
        days_until_expiry: daysUntilExpiry
      };

      const result = await sendTrialExpiryReminder(testMemberObj, daysUntilExpiry, {
        sendEmail: doSendEmail,
        templateDaysAhead: useForced ? forced : daysAhead
      });

      return res.status(200).json({
        success: true,
        test_mode: true,
        send_email: doSendEmail,
        timestamp: new Date().toISOString(),
        test_email: testEmail,
        member_id: testMemberObj.member_id,
        days_until_expiry: daysUntilExpiry,
        email_sent: !!(result.sent && !result.skipped),
        email_skipped: !!result.skipped,
        email_error: result.error || null,
        message_id: result.messageId || null,
        upgrade_url: result.upgrade_url || null,
        // Full rendered email (subject/body/html) for the Admin → Emails
        // tab preview. Populated whenever sendTrialExpiryReminder succeeds
        // in building content — which is before the sendEmail branch, so
        // it's present on both dry-run and live sends.
        preview: result.preview || null,
        email_content_preview: result.preview
          ? { subject: result.preview.subject, upgrade_url: result.upgrade_url || null }
          : { upgrade_url: result.upgrade_url || null }
      });
    }

    const expiringMembers = await getMembersWithExpiringTrials(daysAhead);

    // Send emails to all members with expiring trials
    const emailResults = [];
    let emailsSent = 0;
    let emailsFailed = 0;

    if (expiringMembers.length > 0) {
      console.log(
        `[trial-expiry-reminder] ${doSendEmail ? "Sending emails" : "Skipping send (sendEmail=false); listing members only"} — ${expiringMembers.length} member(s)`
      );
      
      for (const member of expiringMembers) {
        try {
          const result = await sendTrialExpiryReminder(member, member.days_until_expiry, {
            sendEmail: doSendEmail,
            templateDaysAhead: daysAhead
          });
          emailResults.push({
            email: member.email,
            name: member.name,
            trial_expiry_date: member.trial_expiry_date,
            days_until_expiry: member.days_until_expiry,
            sent: !!(result.sent && !result.skipped),
            skipped: !!result.skipped,
            upgrade_url: result.upgrade_url || null,
            error: result.error || null
          });
          
          if (result.sent && !result.skipped) {
            emailsSent++;
          } else if (!result.skipped) {
            emailsFailed++;
          }
        } catch (emailError) {
          console.error(`[trial-expiry-reminder] Error sending email to ${member.email}:`, emailError.message);
          emailResults.push({
            email: member.email,
            name: member.name,
            sent: false,
            error: emailError.message
          });
          emailsFailed++;
        }
      }
    } else {
      console.log(`[trial-expiry-reminder] No members with trials expiring in ${daysAhead} days`);
    }

    const trialStageKey = stageKeyForTrialReminder(daysAhead);
    if (trialStageKey) {
      await logCronRun(supabase, {
        stage_key: trialStageKey,
        webhook: "trial-expiry-reminder-webhook",
        trigger_source: detectTriggerSource(req),
        auth_ok: true,
        members_evaluated: expiringMembers.length,
        sent: emailsSent,
        failed: emailsFailed,
      });
    }

    // Always return success (even if no members found or emails failed)
    return res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
      days_ahead: daysAhead,
      send_email: doSendEmail,
      expiring_trials_found: expiringMembers.length,
      emails_sent: emailsSent,
      emails_failed: emailsFailed,
      email_configured: !!emailTransporter,
      email_results: emailResults,
      expiring_members: expiringMembers
    });

  } catch (error) {
    console.error(`[trial-expiry-reminder] Failed:`, error);
    return res.status(200).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString(),
      expiring_trials_found: 0,
      emails_sent: 0,
      emails_failed: 0
    });
  }
};

// Exposed purely for scripts/email-defaults-parity.js to verify the refactored
// buildEmailContent still produces byte-identical output to the original
// inline builders. Do not import from runtime code.
module.exports.__testing__ = {
  buildEmailContent,
  buildTrialMergeVars,
  resolveTrialStageKey,
  computeSave20State,
  selectTemplateStage,
};
