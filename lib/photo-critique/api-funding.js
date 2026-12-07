/** Admin Credits: Anthropic top-ups vs logged API spend. */

async function fetchTopups(sb) {
  const { data, error } = await sb.from('api_topups').select('*').order('paid_on', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

function sumTopups(rows) {
  let credit = 0;
  let vat = 0;
  let total = 0;
  let firstPaidOn = null;
  for (const r of rows) {
    credit += Number(r.credit_usd) || 0;
    vat += Number(r.vat_usd) || 0;
    total += Number(r.total_usd) || 0;
    if (!firstPaidOn || r.paid_on < firstPaidOn) firstPaidOn = r.paid_on;
  }
  return {
    credit_usd: Math.round(credit * 100) / 100,
    vat_usd: Math.round(vat * 100) / 100,
    total_usd: Math.round(total * 100) / 100,
    first_paid_on: firstPaidOn
  };
}

async function fetchSpendSince(sb, sinceDate) {
  let q = sb.from('api_spend_log').select('cost_usd, cost_gbp, is_test');
  if (sinceDate) q = q.gte('created_at', `${sinceDate}T00:00:00.000Z`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  let usd = 0;
  let membersUsd = 0;
  let testsUsd = 0;
  for (const r of data || []) {
    const u = Number(r.cost_usd) || 0;
    usd += u;
    if (r.is_test) testsUsd += u;
    else membersUsd += u;
  }
  return {
    spent_usd: Math.round(usd * 100) / 100,
    members_usd: Math.round(membersUsd * 100) / 100,
    tests_usd: Math.round(testsUsd * 100) / 100
  };
}

async function fetchMonthSpendGbp(sb, monthKey) {
  const monthStart = `${monthKey}-01`;
  const { data, error } = await sb
    .from('api_spend_log')
    .select('cost_gbp, is_test')
    .gte('created_at', monthStart);
  if (error) throw new Error(error.message);
  let pence = 0;
  let testPence = 0;
  for (const r of data || []) {
    const p = Math.round((Number(r.cost_gbp) || 0) * 100);
    pence += p;
    if (r.is_test) testPence += p;
  }
  return {
    api_cost_pence: pence / 100,
    api_cost_tests_pence: testPence / 100
  };
}

async function fundingSummary(sb) {
  const topups = await fetchTopups(sb);
  const paid = sumTopups(topups);
  const spend = await fetchSpendSince(sb, paid.first_paid_on);
  const left = Math.round((paid.credit_usd - spend.spent_usd) * 100) / 100;
  return { topups, paid, spend, estimated_left_usd: left };
}

module.exports = {
  fetchTopups,
  sumTopups,
  fetchSpendSince,
  fetchMonthSpendGbp,
  fundingSummary
};