// /api/exams/save.js
// Writes exam results to module_results_ms using service role

const memberstackAdmin = require("@memberstack/admin");
const { createClient } = require("@supabase/supabase-js");
const { setCorsHeaders, handlePreflight } = require("./_cors");

module.exports = async (req, res) => {
  // Handle OPTIONS preflight
  if (handlePreflight(req, res)) return;

  // Set CORS headers for all responses
  setCorsHeaders(res);

  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method Not Allowed" });
    }

    const memberstack = memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const { module_id, score_percent, passed, attempt, details, email: bodyEmail } = body || {};

    const { resolveDualMemberIdentity } = require("../../lib/dualMemberIdentity");
    const auth = await resolveDualMemberIdentity(req, {
      route: "exams/save",
      memberstack,
      claimedMemberId: body?.member_id || body?.memberId || null
    });
    if (!auth.ok) {
      return res.status(auth.status || 401).json({ error: auth.error || "Not logged in - no member ID" });
    }
    const memberId = auth.memberId;
    let member = auth.member;
    if (!member && auth.memberstack) {
      try {
        const { data } = await auth.memberstack.members.retrieve({ id: memberId });
        member = data;
      } catch (e) {
        console.warn("[save] Member retrieve failed:", e.message);
      }
    }
    
    // Log received payload for debugging
    console.log("[save] Received payload:", {
      module_id,
      score_percent,
      passed,
      attempt,
      score_percent_type: typeof score_percent,
      passed_type: typeof passed,
      attempt_type: typeof attempt,
      has_email: !!bodyEmail
    });
    
    // Get email from member object OR request body (fallback)
    let email = null;
    if (member && member.auth && member.auth.email) {
      email = member.auth.email;
      console.log("[save] Using email from member object:", email);
    } else if (bodyEmail) {
      email = bodyEmail;
      console.log("[save] Using email from request body (fallback):", email);
    }

    // Validate payload with detailed error messages
    if (!module_id) {
      console.error("[save] Validation failed: module_id is missing");
      return res.status(400).json({ error: "Invalid payload: module_id is required" });
    }
    if (typeof score_percent !== "number") {
      console.error("[save] Validation failed: score_percent is not a number", { score_percent, type: typeof score_percent });
      return res.status(400).json({ error: `Invalid payload: score_percent must be a number (got ${typeof score_percent})` });
    }
    if (typeof passed !== "boolean") {
      console.error("[save] Validation failed: passed is not a boolean", { passed, type: typeof passed });
      return res.status(400).json({ error: `Invalid payload: passed must be a boolean (got ${typeof passed})` });
    }
    if (typeof attempt !== "number") {
      console.error("[save] Validation failed: attempt is not a number", { attempt, type: typeof attempt });
      return res.status(400).json({ error: `Invalid payload: attempt must be a number (got ${typeof attempt})` });
    }

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const { currentBankVersion } = require("../../lib/exam-bank");
    const detailsOut = details && typeof details === "object" ? Object.assign({}, details) : {};
    if (detailsOut.bankVersion == null) detailsOut.bankVersion = currentBankVersion(module_id);

    const { error } = await supabase.from("module_results_ms").insert([{
      memberstack_id: memberId,
      email: email || null,
      module_id,
      score_percent,
      passed,
      attempt,
      details: detailsOut
    }]);
    
    console.log("[save] Inserting result:", { memberstack_id: memberId, email, module_id, score_percent, passed, attempt });

    if (error) {
      console.error("[save] Supabase error:", error);
      return res.status(500).json({ error: error.message });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("[save] Error:", e);
    return res.status(500).json({ error: "Server error" });
  }
};
