/** Unreviewed queue for admin Next / Previous (list order, live after save). */

function asRows(list) {
  return Array.isArray(list) ? list : [];
}

function filterReviewQueue(items, { batch } = {}) {
  let rows = asRows(items).filter((i) => !i.reviewed && i.status !== 'failed' && i.status !== 'error');
  if (batch && batch !== 'any') rows = rows.filter((i) => i.batch_label === batch);
  return rows;
}

/** Next unreviewed after `id` in list order; wrap to the start if none remain after it. */
function nextUnreviewedAfter(list, id) {
  const rows = asRows(list);
  if (!rows.length) return null;
  const idx = rows.findIndex((i) => i.id === id);
  if (idx === -1) return rows[0];
  if (idx < rows.length - 1) return rows[idx + 1];
  return rows.find((i) => i.id !== id) || null;
}

function prevUnreviewed(list, id) {
  const rows = asRows(list);
  const idx = rows.findIndex((i) => i.id === id);
  if (idx > 0) return rows[idx - 1];
  return null;
}

function queueQuery(q = {}) {
  const out = {};
  if (q.batch && q.batch !== 'any') out.batch = String(q.batch);
  if (q.tab) out.tab = String(q.tab);
  return out;
}

module.exports = {
  filterReviewQueue,
  nextUnreviewedAfter,
  prevUnreviewed,
  queueQuery
};
