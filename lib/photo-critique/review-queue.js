/** Unreviewed queue for admin Next / Previous (list order, live after save). */

function asRows(list) {
  return Array.isArray(list) ? list : [];
}

function matchesBatch(row, batch) {
  if (!batch || batch === 'any') return true;
  return row.batch_label === batch;
}

function isReviewable(row) {
  return row && !row.reviewed && row.status !== 'failed' && row.status !== 'error';
}

function filterReviewQueue(items, { batch } = {}) {
  return asRows(items).filter((i) => isReviewable(i) && matchesBatch(i, batch));
}

/** After save: next unreviewed in master API list order (same order as review list page). */
function nextUnreviewedInListOrder(items, id, { batch } = {}) {
  const rows = asRows(items).filter((i) => matchesBatch(i, batch));
  const idx = rows.findIndex((i) => i.id === id);
  const pick = (from, to) => {
    for (let i = from; i < to; i += 1) {
      if (isReviewable(rows[i])) return rows[i];
    }
    return null;
  };
  if (idx >= 0) {
    const after = pick(idx + 1, rows.length);
    if (after) return after;
    return pick(0, idx);
  }
  return rows.find((i) => isReviewable(i)) || null;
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
  nextUnreviewedInListOrder,
  nextUnreviewedAfter,
  prevUnreviewed,
  queueQuery
};
