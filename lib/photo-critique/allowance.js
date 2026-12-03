async function monthlyLimit(sb) {
  const { data } = await sb
    .from('academy_config')
    .select('value_int')
    .eq('key', 'photo_critique_monthly_limit')
    .maybeSingle();
  return data?.value_int ?? 5;
}

function monthStartIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

async function usedThisMonth(sb, memberId, now = new Date()) {
  const { count, error } = await sb
    .from('critiques')
    .select('id', { count: 'exact', head: true })
    .eq('member_id', memberId)
    .eq('source', 'member')
    .gte('created_at', monthStartIso(now))
    .neq('status', 'failed');
  if (error) throw new Error(error.message || JSON.stringify(error));
  return count || 0;
}

async function allowanceOf(sb, memberId, { unlimited = false } = {}) {
  const limit = await monthlyLimit(sb);
  if (unlimited) return { limit: null, used: 0, left: null, unlimited: true };
  const used = await usedThisMonth(sb, memberId);
  return { limit, used, left: Math.max(0, limit - used), unlimited: false };
}

module.exports = { monthlyLimit, usedThisMonth, allowanceOf, monthStartIso };
