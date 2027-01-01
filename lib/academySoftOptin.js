const SOURCE = "Academy trial sign-up";

function normEmail(email) {
  const s = String(email || "").trim().toLowerCase();
  return s || null;
}

async function grantOnTrialSignup(sb, { memberId, email } = {}) {
  if (!memberId) return { ok: false, reason: "no_member" };
  const { data: existing, error: readErr } = await sb
    .from("academy_soft_optin")
    .select("member_id, academy_soft_optin, opted_out_at")
    .eq("member_id", memberId)
    .maybeSingle();
  if (readErr) throw readErr;
  if (existing?.opted_out_at || existing?.academy_soft_optin === false) {
    return { ok: true, skipped: "opted_out" };
  }
  if (existing?.academy_soft_optin) return { ok: true, skipped: "already" };
  const now = new Date().toISOString();
  const { error } = await sb.from("academy_soft_optin").upsert({
    member_id: memberId,
    email: normEmail(email),
    academy_soft_optin: true,
    source: SOURCE,
    opted_in_at: now,
    updated_at: now,
  }, { onConflict: "member_id" });
  if (error) throw error;
  return { ok: true, granted: true };
}

async function revokePermanent(sb, { memberId, email, reason } = {}) {
  const now = new Date().toISOString();
  const patch = {
    academy_soft_optin: false,
    opted_out_at: now,
    opt_out_reason: String(reason || "unsubscribe").slice(0, 80),
    updated_at: now,
  };
  let q = sb.from("academy_soft_optin").update(patch).eq("academy_soft_optin", true);
  if (memberId) q = q.eq("member_id", memberId);
  else if (normEmail(email)) q = q.ilike("email", normEmail(email));
  else return { ok: false, reason: "no_key" };
  const { data, error } = await q.select("member_id");
  if (error) throw error;
  return { ok: true, revoked: (data || []).length };
}

async function revokedMemberIds(sb, memberIds) {
  const ids = [...new Set((memberIds || []).filter(Boolean))];
  if (!ids.length) return new Set();
  const ban = new Set();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb
      .from("academy_soft_optin")
      .select("member_id")
      .in("member_id", ids.slice(i, i + 200))
      .eq("academy_soft_optin", false);
    if (error) throw error;
    (data || []).forEach((r) => ban.add(r.member_id));
  }
  return ban;
}

async function dropRevoked(sb, ids) {
  const ban = await revokedMemberIds(sb, [...ids]);
  return new Set([...ids].filter((id) => !ban.has(id)));
}

async function filterSendable(sb, rows) {
  const ban = await revokedMemberIds(sb, (rows || []).map((r) => r.member_id));
  return (rows || []).filter((r) => !ban.has(r.member_id));
}

async function syncAcademySideRevokes(sb) {
  const { isInternalAcademyEmail } = require("./academy-pricing");
  const { data: live, error: liveErr } = await sb
    .from("academy_soft_optin")
    .select("member_id, email")
    .eq("academy_soft_optin", true);
  if (liveErr) throw liveErr;
  const rows = live || [];
  const { data: internal } = await sb.from("academy_internal_accounts").select("member_id");
  const internalIds = new Set((internal || []).map((r) => r.member_id));
  const { data: opted } = await sb
    .from("academy_trial_history")
    .select("member_id")
    .eq("reengagement_opted_out", true);
  const optedIds = new Set((opted || []).map((r) => r.member_id));
  const ids = [];
  for (const row of rows) {
    if (internalIds.has(row.member_id) || optedIds.has(row.member_id) || isInternalAcademyEmail(row.email)) {
      ids.push(row.member_id);
    }
  }
  if (!ids.length) return { checked: rows.length, revoked: 0 };
  const now = new Date().toISOString();
  const { data, error } = await sb
    .from("academy_soft_optin")
    .update({
      academy_soft_optin: false,
      opted_out_at: now,
      opt_out_reason: "unsubscribe",
      updated_at: now,
    })
    .in("member_id", ids)
    .eq("academy_soft_optin", true)
    .select("member_id");
  if (error) throw error;
  return { checked: rows.length, revoked: (data || []).length };
}

module.exports = {
  SOURCE,
  normEmail,
  grantOnTrialSignup,
  revokePermanent,
  revokedMemberIds,
  dropRevoked,
  filterSendable,
  syncAcademySideRevokes,
};
