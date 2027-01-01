const { createClient } = require("@supabase/supabase-js");
const { authorizeSideEffect } = require("../../lib/adminSideEffectAuth");
const { syncAcademySideRevokes } = require("../../lib/academySoftOptin");

function getSupabase() {
  return createClient(
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }
  const auth = authorizeSideEffect(req);
  if (!auth.ok) return res.status(401).json({ error: "Unauthorized" });
  try {
    const result = await syncAcademySideRevokes(getSupabase());
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error("[academy-soft-optin-sync]", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
