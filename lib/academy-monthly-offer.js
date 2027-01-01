const FLAG_KEY = 'monthly_offer_enabled';

function flagFromRow(row) {
  if (!row) return false;
  if (row.value_text != null) {
    const t = String(row.value_text).trim().toLowerCase();
    if (t === 'true' || t === '1' || t === 'on') return true;
    if (t === 'false' || t === '0' || t === 'off') return false;
  }
  return Number(row.value_int) === 1;
}

async function readMonthlyOfferEnabled(sb) {
  const { data, error } = await sb
    .from('academy_config')
    .select('value_int, value_text')
    .eq('key', FLAG_KEY)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return flagFromRow(data);
}

async function writeMonthlyOfferEnabled(sb, enabled) {
  const on = !!enabled;
  const { error } = await sb.from('academy_config').upsert({
    key: FLAG_KEY,
    value_int: on ? 1 : 0,
    value_text: on ? 'true' : 'false',
    description: 'When true, trial/lapsed/new visitors see the £8.99 monthly plan. Annual members never see it.',
    updated_at: new Date().toISOString()
  }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
  return on;
}

function shouldCancelMonthlyForDoublePlan(eventType, priceKind, hasAnnual, monthlySubCount) {
  if (!hasAnnual || Number(monthlySubCount) < 1) return false;
  if (eventType !== 'invoice.paid' && eventType !== 'customer.subscription.created') return false;
  return priceKind === 'monthly' || priceKind === 'annual';
}

async function flagDoublePlan(sb, memberId, detail) {
  if (!sb || !memberId) return;
  const { error } = await sb.from('academy_plan_alerts').insert({
    member_id: memberId,
    alert_type: 'double_billing',
    detail: detail || {}
  });
  if (error && !String(error.message || '').includes('duplicate')) {
    console.warn('[academy-monthly-offer] double-plan alert failed', error.message);
  }
}

module.exports = {
  FLAG_KEY,
  flagFromRow,
  readMonthlyOfferEnabled,
  writeMonthlyOfferEnabled,
  shouldCancelMonthlyForDoublePlan,
  flagDoublePlan
};
