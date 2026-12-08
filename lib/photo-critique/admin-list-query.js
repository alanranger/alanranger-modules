/** Admin critiques list paging + GET query (Q1715). */

const PAGE_SIZE = 25;
const THUMB_BATCH = 50;

function parseAdminListQuery(req) {
  const q = req.query || {};
  const view = String(q.view || 'list').trim() || 'list';
  const ids = String(q.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, THUMB_BATCH);
  return { view, ids };
}

function firstPageIds(rows) {
  return (rows || []).slice(0, PAGE_SIZE).map((r) => r.id).filter(Boolean);
}

module.exports = { PAGE_SIZE, THUMB_BATCH, parseAdminListQuery, firstPageIds };
