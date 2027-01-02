/** Admin Credits: Anthropic top-ups vs logged API spend.
 * No documented live credit-balance or invoices API. Cost API is historical spend only.
 */

const { londonMonthKey } = require('./credits');
const UK_VAT = 1.2;
const DEFAULT_USD_GBP = 0.79;
const USD_GBP_CONFIG_KEY = 'critique_usd_to_gbp_rate';

async function fetchUsdGbpRate(sb) {
  const { data } = await sb.from('academy_config').select('value_text').eq('key', USD_GBP_CONFIG_KEY).maybeSingle();
  const raw = data?.value_text;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_USD_GBP;
}

function gbpFromUsd(usd, rate, { inclVat = false } = {}) {
  const mult = inclVat ? UK_VAT : 1;
  return Math.round((Number(usd) || 0) * rate * mult * 100) / 100;
}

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
    .select('cost_gbp, cost_usd, is_test')
    .gte('created_at', monthStart);
  if (error) throw new Error(error.message);
  let gbp = 0;
  let usd = 0;
  let testGbp = 0;
  for (const r of data || []) {
    const g = Number(r.cost_gbp) || 0;
    const u = Number(r.cost_usd) || 0;
    gbp += g;
    usd += u;
    if (r.is_test) testGbp += g;
  }
  return {
    api_cost_gbp: Math.round(gbp * 100) / 100,
    api_cost_usd: Math.round(usd * 100) / 100,
    api_cost_tests_gbp: Math.round(testGbp * 100) / 100,
    /** @deprecated use api_cost_gbp */
    api_cost_pence: Math.round(gbp * 100) / 100,
    api_cost_tests_pence: Math.round(testGbp * 100) / 100
  };
}

async function fetchAnthropicBilledUsd(sinceDate) {
  const key = process.env.ANTHROPIC_ADMIN_API_KEY;
  if (!key || !sinceDate) return null;
  const url = new URL('https://api.anthropic.com/v1/organizations/analytics/cost');
  url.searchParams.set('starting_at', `${sinceDate}T00:00:00Z`);
  url.searchParams.set('ending_at', new Date().toISOString());
  url.searchParams.set('bucket_width', '1d');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(url, {
      headers: {
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'analytics-usage-cost-2026-08-24'
      },
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    const json = await res.json();
    let usd = 0;
    for (const bucket of json.data || []) {
      const rows = bucket.results || [bucket];
      for (const row of rows) {
        const amt = Number(row.cost?.amount ?? row.amount ?? 0);
        if (Number.isFinite(amt)) usd += amt;
      }
    }
    return Math.round(usd * 100) / 100;
  } catch (_e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function ensureKnownTopups(sb) {
  const { KNOWN_TOPUPS } = require('./anthropic-invoices');
  for (const row of KNOWN_TOPUPS) {
    const { error } = await sb.from('api_topups').insert({
      paid_on: row.paid_on,
      receipt_no: row.receipt_no,
      credit_usd: row.credit_usd,
      vat_usd: row.vat_usd,
      total_usd: row.total_usd,
      note: row.note || null
    });
    if (error && error.code !== '23505' && !/duplicate|unique/i.test(error.message || '')) {
      throw new Error(error.message);
    }
  }
}

async function fundingSummary(sb, opts = {}) {
  const importMeta = { attempted: false, error: null };
  await ensureKnownTopups(sb).catch((e) => {
    importMeta.error = e.message || String(e);
  });
  if (opts.importInvoices) {
    importMeta.attempted = true;
    try {
      const { importAnthropicInvoices } = require('./anthropic-invoices');
      await Promise.race([
        importAnthropicInvoices(sb),
        new Promise((_, rej) => setTimeout(() => rej(new Error('invoice import timeout')), 3000))
      ]);
    } catch (e) {
      importMeta.error = importMeta.error || e.message || String(e);
    }
  }
  const rate = await fetchUsdGbpRate(sb);
  const topups = await fetchTopups(sb);
  const paid = sumTopups(topups);
  const spend = await fetchSpendSince(sb, paid.first_paid_on);
  const monthKey = londonMonthKey();
  const monthSpend = await fetchMonthSpendGbp(sb, monthKey);
  const billedUsd = await fetchAnthropicBilledUsd(paid.first_paid_on);
  const paidGbp = gbpFromUsd(paid.total_usd, rate, { inclVat: false });
  const spendGbp = gbpFromUsd(spend.spent_usd, rate, { inclVat: true });
  const membersGbp = gbpFromUsd(spend.members_usd, rate, { inclVat: true });
  const testsGbp = gbpFromUsd(spend.tests_usd, rate, { inclVat: true });
  const monthGbpInclVat = Math.round(monthSpend.api_cost_gbp * UK_VAT * 100) / 100;
  const remainingUsd = Math.round((paid.credit_usd - spend.spent_usd) * 100) / 100;
  const remainingGbp = gbpFromUsd(remainingUsd, rate, { inclVat: true });
  const otherUsd = billedUsd == null ? null : Math.max(0, Math.round((billedUsd - spend.spent_usd) * 100) / 100);
  const impliedConsole = billedUsd == null ? null : Math.round((paid.credit_usd - billedUsd) * 100) / 100;
  const consoleMismatch = impliedConsole != null && Math.abs(remainingUsd - impliedConsole) > 5;
  return {
    topups,
    paid,
    spend,
    usd_gbp_rate: rate,
    import: importMeta,
    display: {
      paid_gbp_incl_vat: paidGbp,
      paid_usd: paid.total_usd,
      spend_gbp_incl_vat: spendGbp,
      spend_usd: spend.spent_usd,
      members_gbp_incl_vat: membersGbp,
      tests_gbp_incl_vat: testsGbp,
      other_usd: otherUsd,
      other_gbp_incl_vat: otherUsd == null ? null : gbpFromUsd(otherUsd, rate, { inclVat: true }),
      month_spend_gbp_incl_vat: monthGbpInclVat,
      month_spend_usd: monthSpend.api_cost_usd,
      remaining_usd: remainingUsd,
      remaining_gbp_incl_vat: remainingGbp,
      as_of: new Date().toISOString(),
      balance_source: 'paid_minus_app_spend',
      billed_usd: billedUsd,
      implied_console_usd: impliedConsole,
      console_mismatch: consoleMismatch
    }
  };
}

module.exports = {
  UK_VAT,
  DEFAULT_USD_GBP,
  USD_GBP_CONFIG_KEY,
  fetchUsdGbpRate,
  gbpFromUsd,
  fetchTopups,
  sumTopups,
  fetchSpendSince,
  fetchMonthSpendGbp,
  fetchAnthropicBilledUsd,
  fundingSummary
};