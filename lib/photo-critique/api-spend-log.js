/** Append-only log of Anthropic API spend — survives critique row deletes. */

const { costUsdFromUsage, costPenceFromUsage, USD_TO_GBP } = require('./pricing');

function callKindFromPhase(phase, critique = {}) {
  const p = String(phase || '');
  if (p === 'comparison') return 'comparison';
  if (p.includes('reedit') || critique.parent_critique_id) return 'reedit';
  if (p === 'cache_warm' || p === 'other') return 'other';
  return 'critique';
}

function spendRowFromUsage({
  critique_id = null,
  memberstack_id = null,
  is_test = false,
  call_kind = 'critique',
  model,
  usage = {},
  opts = {}
}) {
  const cost_usd = costUsdFromUsage(model, usage, opts);
  const cost_gbp = Math.round(costPenceFromUsage(model, usage, opts)) / 100;
  return {
    critique_id: critique_id || null,
    memberstack_id: memberstack_id || null,
    is_test: !!is_test,
    call_kind,
    model: model || null,
    input_tokens: usage.input_tokens || 0,
    output_tokens: usage.output_tokens || 0,
    cost_usd,
    cost_gbp,
    usd_to_gbp_rate: USD_TO_GBP
  };
}

async function logApiSpend(sb, row) {
  if (!sb || !row) return null;
  const payload = spendRowFromUsage(row);
  if (payload.cost_usd <= 0 && payload.input_tokens <= 0 && payload.output_tokens <= 0) {
    return null;
  }
  const { data, error } = await sb.from('api_spend_log').insert(payload).select('id').maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function logApiSpendFromAttempt(sb, critique, { phase, model, usage, opts } = {}) {
  const isTest = critique?.source === 'test_batch' || critique?.is_test === true;
  return logApiSpend(sb, {
    critique_id: critique?.id,
    memberstack_id: critique?.member_id,
    is_test: isTest,
    call_kind: callKindFromPhase(phase, critique),
    model,
    usage: usage || {},
    opts
  });
}

module.exports = {
  callKindFromPhase,
  spendRowFromUsage,
  logApiSpend,
  logApiSpendFromAttempt
};