// API endpoint to fetch member data including photography style
// Dual-accept: verified Bearer preferred; legacy ?memberId= still allowed.
const { createClient } = require("@supabase/supabase-js");
const { resolveDualMemberIdentity } = require("../../lib/dualMemberIdentity");

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://dqrtcsvqsfgbqmnonkpt.supabase.co";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

function pickLatestLoginPerDay(timestamps, limit = 5) {
  const bestByDay = new Map();
  for (const ts of timestamps || []) {
    if (!ts) continue;
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) continue;
    const key = d.toISOString().slice(0, 10);
    const prev = bestByDay.get(key);
    if (!prev || d.getTime() > new Date(prev).getTime()) bestByDay.set(key, ts);
  }
  return [...bestByDay.values()]
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())
    .slice(0, limit);
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://www.alanranger.com');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Memberstack-Id');
  res.setHeader('Access-Control-Allow-Credentials', 'true');

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const auth = await resolveDualMemberIdentity(req, {
      route: "academy/member-data",
      claimedMemberId: req.query.memberId || null
    });
    if (!auth.ok) {
      return res.status(auth.status || 401).json({ error: auth.error || "Not authenticated" });
    }

    const memberId = auth.memberId;
    if (!memberId) {
      return res.status(400).json({ error: "memberId is required" });
    }

    const { data, error } = await supabase
      .from("ms_members_cache")
      .select("*")
      .eq("member_id", memberId)
      .single();

    if (error) {
      console.error("[member-data] Supabase error:", error);
      return res.status(500).json({
        error: "Failed to fetch member data",
        details: error.message,
      });
    }

    if (!data) {
      return res.status(404).json({ error: "Member not found" });
    }

    const { data: loginEvents, error: loginError } = await supabase
      .from("academy_events")
      .select("created_at")
      .eq("member_id", memberId)
      .eq("event_type", "login")
      .order("created_at", { ascending: false })
      .limit(60);

    const response = { ...data, identity_via: auth.via };
    if (loginError) {
      console.error("[member-data] Error fetching last login:", loginError);
    }

    const loginTimestamps = Array.isArray(loginEvents)
      ? loginEvents.map((event) => event?.created_at).filter(Boolean)
      : [];

    if (loginTimestamps.length > 0) {
      const now = new Date();
      const mostRecent = new Date(loginEvents?.[0]?.created_at || loginTimestamps[0]);
      const timeSinceMostRecent = now.getTime() - mostRecent.getTime();
      const twoMinutesAgo = 2 * 60 * 1000;

      let cleanedLogins = loginTimestamps.slice();
      if (cleanedLogins.length >= 2 && timeSinceMostRecent < twoMinutesAgo) {
        response.last_login = cleanedLogins[1];
        cleanedLogins = cleanedLogins.slice(1);
      } else {
        response.last_login = cleanedLogins[0];
      }

      response.last_logins = pickLatestLoginPerDay(cleanedLogins, 5);
    } else if (data.updated_at) {
      response.last_login = data.updated_at;
      response.last_logins = [data.updated_at];
    } else {
      response.last_logins = [];
    }

    if (!response.last_login && data.raw && typeof data.raw === 'object') {
      if (data.raw.lastLogin) {
        response.last_login = data.raw.lastLogin;
      } else if (data.raw.data && data.raw.data.lastLogin) {
        response.last_login = data.raw.data.lastLogin;
      }
    }

    return res.status(200).json(response);

  } catch (error) {
    console.error("[member-data] Fatal error:", error);
    return res.status(500).json({
      error: "Internal server error",
      details: error.message,
    });
  }
};
