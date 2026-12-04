/**
 * Fail-closed auth for cron / webhook / side-effect admin APIs.
 * Unauthenticated callers must get 401 before any Memberstack, Supabase or SMTP work.
 *
 * Accepted credentials (any one):
 * - Authorization: Bearer ${CRON_SECRET}  (Vercel Cron injects this when CRON_SECRET is set)
 * - x-cron-secret: ${CRON_SECRET}
 * - x-webhook-secret or ?secret= ${ORPHANED_WEBHOOK_SECRET} (Zapier / manual)
 */

function authorizeSideEffect(req) {
  const cronSecret = process.env.CRON_SECRET || process.env.CLEANUP_SECRET || "";
  const webhookSecret = process.env.ORPHANED_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || "";

  const authHeader = String(req.headers.authorization || "");
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const cronHeader = String(req.headers["x-cron-secret"] || "").trim();
  const webhookHeader = String(req.headers["x-webhook-secret"] || "").trim();
  const querySecret = String(req.query?.secret || "").trim();

  if (cronSecret) {
    if (bearer && bearer === cronSecret) return { ok: true, via: "cron-bearer" };
    if (cronHeader && cronHeader === cronSecret) return { ok: true, via: "cron-header" };
    if (querySecret && querySecret === cronSecret) return { ok: true, via: "cron-query" };
  }

  if (webhookSecret) {
    if (webhookHeader && webhookHeader === webhookSecret) return { ok: true, via: "webhook-header" };
    if (querySecret && querySecret === webhookSecret) return { ok: true, via: "webhook-query" };
  }

  if (!cronSecret && !webhookSecret) {
    console.error("[adminSideEffectAuth] No CRON_SECRET or ORPHANED_WEBHOOK_SECRET configured — denying");
  }

  return { ok: false, status: 401, error: "Unauthorized" };
}

module.exports = { authorizeSideEffect };
