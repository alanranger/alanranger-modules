/** Per-key request window for anonymous endpoints (best-effort, in-memory). */

const buckets = new Map();

function prune(now, windowMs) {
  for (const [k, v] of buckets) {
    if (now - v.start > windowMs) buckets.delete(k);
  }
}

function allow(key, { limit = 60, windowMs = 60_000 } = {}) {
  const now = Date.now();
  if (buckets.size > 5000) prune(now, windowMs);
  let b = buckets.get(key);
  if (!b || now - b.start > windowMs) {
    b = { start: now, count: 0 };
    buckets.set(key, b);
  }
  b.count += 1;
  return b.count <= limit;
}

module.exports = { allow };