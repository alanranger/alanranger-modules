/** Claude model prices (USD per million tokens) and GBP conversion for logging. */

const USD_TO_GBP = 0.79;

const MODEL_PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cache_read: 0.2, cache_write: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 },
  'claude-sonnet-4-20250514': { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
  mock: { input: 0, output: 0, cache_read: 0, cache_write: 0 }
};

function pricesFor(model) {
  if (MODEL_PRICES[model]) return MODEL_PRICES[model];
  const id = String(model || '');
  if (id.includes('sonnet-4')) return MODEL_PRICES['claude-sonnet-4-20250514'];
  if (id.includes('sonnet')) return MODEL_PRICES['claude-sonnet-5-5'];
  return MODEL_PRICES['claude-opus-5-5'];
}

// Anthropic Message Batches API bills every token (input, output, cache) at 50%.
const BATCH_DISCOUNT = 0.5;

function costUsdFromUsage(model, usage = {}, opts = {}) {
  const p = pricesFor(model);
  const input = usage.input_tokens || 0;
  const output = usage.output_tokens || 0;
  const cacheRead = usage.cache_read_input_tokens || 0;
  const cacheWrite = usage.cache_creation_input_tokens || 0;
  const usd =
    (input / 1e6) * p.input +
    (output / 1e6) * p.output +
    (cacheRead / 1e6) * p.cache_read +
    (cacheWrite / 1e6) * p.cache_write;
  const discount = opts.batch ? BATCH_DISCOUNT : 1;
  return Math.round(usd * discount * 1e6) / 1e6;
}

function costPenceFromUsage(model, usage = {}, opts = {}) {
  const usd = costUsdFromUsage(model, usage, opts);
  return Math.round(usd * USD_TO_GBP * 100 * 100) / 100;
}

function sumUsage(a = {}, b = {}) {
  return {
    input_tokens: (a.input_tokens || 0) + (b.input_tokens || 0),
    output_tokens: (a.output_tokens || 0) + (b.output_tokens || 0),
    cache_read_input_tokens: (a.cache_read_input_tokens || 0) + (b.cache_read_input_tokens || 0),
    cache_creation_input_tokens: (a.cache_creation_input_tokens || 0) + (b.cache_creation_input_tokens || 0)
  };
}

module.exports = {
  USD_TO_GBP,
  BATCH_DISCOUNT,
  MODEL_PRICES,
  pricesFor,
  costUsdFromUsage,
  costPenceFromUsage,
  sumUsage
};
