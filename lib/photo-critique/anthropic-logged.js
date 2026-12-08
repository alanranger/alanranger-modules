/**
 * ONLY module allowed to construct the Anthropic SDK or hit api.anthropic.com.
 * Every call writes api_spend_log (or refuses if Supabase is missing).
 */
const { AsyncLocalStorage } = require('async_hooks');
const Anthropic = require('@anthropic-ai/sdk');
const { getSupabase } = require('./supabase');
const { logApiSpend } = require('./api-spend-log');

const als = new AsyncLocalStorage();

function withSpendContext(ctx, fn) {
  const prev = als.getStore() || {};
  return als.run({ ...prev, ...ctx }, fn);
}

function spendContext() {
  return als.getStore() || {};
}

function requireSpendDb(explicit) {
  const ctx = spendContext();
  const sb = explicit !== undefined ? explicit : (ctx.sb !== undefined ? ctx.sb : getSupabase());
  if (!sb) {
    throw new Error('Anthropic call refused: no Supabase (spend would be unlogged)');
  }
  return sb;
}

function sdk() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY missing');
  return new Anthropic({ apiKey });
}

function resolvedTestFlag(opts, ctx, critiqueId) {
  if (opts.is_test != null) return !!opts.is_test;
  if (ctx.is_test != null) return !!ctx.is_test;
  return !critiqueId;
}

async function logMessageUsage(opts = {}) {
  const ctx = spendContext();
  const sb = requireSpendDb(opts.sb !== undefined ? opts.sb : undefined);
  const critique_id = opts.critique_id || ctx.critique_id || null;
  try {
    return await logApiSpend(sb, {
      critique_id,
      memberstack_id: opts.memberstack_id || ctx.memberstack_id || null,
      is_test: resolvedTestFlag(opts, ctx, critique_id),
      call_kind: opts.call_kind || ctx.call_kind || 'critique',
      model: opts.model,
      usage: opts.usage || {},
      opts: { batch: !!opts.batch },
      request_id: opts.request_id || null
    });
  } catch (e) {
    const msg = String(e.message || e);
    if (msg.includes('duplicate') || msg.includes('23505')) return null;
    console.error('[anthropic-logged] spend log failed');
    return null;
  }
}

async function createMessage(params, opts = {}) {
  requireSpendDb(opts.sb !== undefined ? opts.sb : undefined);
  const resp = await sdk().messages.create(params, opts.createOpts);
  await logMessageUsage({
    ...opts,
    model: params.model,
    usage: resp.usage || {},
    request_id: resp.id || null
  });
  return resp;
}

async function createMessageBatch(body, opts = {}) {
  requireSpendDb(opts.sb !== undefined ? opts.sb : undefined);
  return sdk().messages.batches.create(body);
}

async function retrieveMessageBatch(id, opts = {}) {
  requireSpendDb(opts.sb !== undefined ? opts.sb : undefined);
  return sdk().messages.batches.retrieve(id);
}

async function resultsMessageBatch(id, opts = {}) {
  requireSpendDb(opts.sb !== undefined ? opts.sb : undefined);
  return sdk().messages.batches.results(id);
}

module.exports = {
  withSpendContext,
  spendContext,
  requireSpendDb,
  logMessageUsage,
  createMessage,
  createMessageBatch,
  retrieveMessageBatch,
  resultsMessageBatch
};
