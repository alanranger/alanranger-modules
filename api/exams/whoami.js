// /api/exams/whoami.js
// Returns the logged-in Memberstack member identity (or 401).
// Dual-accept: verified Bearer preferred; legacy X-Memberstack-Id still allowed.

const {
  setCorsHeaders,
  handlePreflight,
  requestHasAuthEvidence
} = require("./_cors");
const { resolveDualMemberIdentity } = require("../../lib/dualMemberIdentity");

module.exports = async (req, res) => {
  if (handlePreflight(req, res)) return;
  setCorsHeaders(res);

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  if (!requestHasAuthEvidence(req)) {
    return res.status(401).json({ error: "Not logged in" });
  }

  try {
    const auth = await resolveDualMemberIdentity(req, { route: "exams/whoami" });
    if (!auth.ok) {
      return res.status(auth.status || 401).json({ error: auth.error || "Not logged in" });
    }

    if (auth.member) {
      return res.status(200).json({
        memberstack_id: auth.member.id,
        email: auth.member.auth?.email || auth.email || null,
        permissions: auth.member.permissions || [],
        planConnections: auth.member.planConnections || [],
        identity_via: auth.via
      });
    }

    if (auth.memberstack) {
      try {
        const { data } = await auth.memberstack.members.retrieve({ id: auth.memberId });
        return res.status(200).json({
          memberstack_id: data?.id,
          email: data?.auth?.email || null,
          permissions: data?.permissions || [],
          planConnections: data?.planConnections || [],
          identity_via: auth.via
        });
      } catch (_e) {
        if (auth.via === "legacy") {
          return res.status(401).json({ error: "Invalid member ID" });
        }
        return res.status(401).json({ error: "Invalid session" });
      }
    }

    return res.status(401).json({ error: "Not logged in" });
  } catch (_e) {
    console.error("[whoami] Error");
    return res.status(401).json({ error: "Unauthorized" });
  }
};
