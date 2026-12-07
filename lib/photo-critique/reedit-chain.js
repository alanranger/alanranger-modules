/**
 * Re-edit chain: oldest→newest summaries, latest-descendant pick, compact prompt text.
 */

const { formatCritiqueWhen } = require('./critique-time');

const CHAIN_MAX = 8;

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return t.length <= n ? t : `${t.slice(0, n - 1).trim()}…`;
}

function ukDay(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function compactVersion(row) {
  const c = (row && row.critique) || {};
  const noMain = !!(c.step4 && c.step4.no_main_issue);
  const keepPts = (c.step3?.points || [])
    .filter((p) => p && p.status === 'ok')
    .map((p) => clip(`${p.label || ''} ${p.text || ''}`.trim(), 70))
    .filter(Boolean)
    .slice(0, 3);
  const keepEdits = (c.edits || [])
    .filter((e) => /\bkeep\b/i.test(String(e)))
    .map((e) => clip(e, 90))
    .slice(0, 2);
  return {
    id: row.id,
    created_at: row.created_at,
    main_issue: noMain ? 'No main issue' : clip(c.step4?.headline || c.step4?.body || '', 100) || 'not recorded',
    working: clip(c.step3?.body || '', 80) || 'not recorded',
    keep: [...keepPts, ...keepEdits].slice(0, 4),
    edits: (c.edits || []).map((e) => clip(e, 70)).slice(0, 3),
    parent_issue_status: c.comparison?.parent_issue_status || null,
    parent_issue_summary: clip(c.comparison?.parent_issue_summary || '', 80),
    improved: (c.comparison?.improved || []).map((s) => clip(s, 80)).slice(0, 2)
  };
}

function formatChain(chain) {
  if (!Array.isArray(chain) || !chain.length) return '';
  const lines = chain.map((v, i) => {
    const keep = (v.keep || []).join('; ') || v.working || 'none';
    const edits = (v.edits || []).join('; ') || 'none';
    return `${i + 1}) ${formatCritiqueWhen(v.created_at)} — Main issue: ${v.main_issue}. Keep: ${keep}. Edits: ${edits}.`;
  });
  return `EARLIER VERSIONS IN THIS RE-EDIT CHAIN (oldest first): ${lines.join(' ')}`;
}

function tokenEstimate(text) {
  return Math.ceil(String(text || '').length / 4);
}

/** Default to the newer completed re-edit when one exists. Kept for tests; upload now uses pickChainEndParent. */
function pickReeditParent({ requestedId, latestId, choice }) {
  if (!latestId || latestId === requestedId) return requestedId;
  if (choice === 'this') return requestedId;
  return latestId;
}

function resolveRootAndLatest(chainOldestFirst) {
  if (!Array.isArray(chainOldestFirst) || !chainOldestFirst.length) {
    return { root: null, latest: null };
  }
  return {
    root: chainOldestFirst[0],
    latest: chainOldestFirst[chainOldestFirst.length - 1]
  };
}

/** New re-edit always attaches to the latest complete version in the tree. */
function pickChainEndParent({ clickedId, latestId }) {
  return latestId || clickedId;
}

function summarizeLatest(row) {
  if (!row) return null;
  return {
    id: row.id,
    created_at: row.created_at,
    title: (row.critique && row.critique.title) || null,
    intention: row.intention || null
  };
}

async function fetchCritiqueRow(sb, id) {
  const { data } = await sb
    .from('critiques')
    .select('id, created_at, parent_critique_id, status, intention, critique')
    .eq('id', id)
    .maybeSingle();
  return data || null;
}

async function fetchCompleteChildren(sb, parentId) {
  const { data } = await sb
    .from('critiques')
    .select('id, created_at, intention, critique')
    .eq('parent_critique_id', parentId)
    .eq('status', 'complete');
  return data || [];
}

/** Walk parent_critique_id up to the root. Returns complete rows oldest-first. */
async function walkChainToRoot(parentId, fetchRow, max = CHAIN_MAX) {
  if (!parentId) return [];
  const rows = [];
  let id = parentId;
  const seen = new Set();
  while (id && rows.length < max && !seen.has(id)) {
    seen.add(id);
    const row = await fetchRow(id);
    if (!row) break;
    rows.push(row);
    id = row.parent_critique_id;
  }
  return rows.filter((r) => r.status === 'complete').reverse();
}

/** Newest completed descendant of rootId, or null if none. */
async function latestCompletedDescendant(rootId, fetchChildren) {
  if (!rootId) return null;
  let latest = null;
  const queue = [rootId];
  const seen = new Set();
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const kids = await fetchChildren(id);
    for (const row of kids || []) {
      if (!latest || row.created_at > latest.created_at) latest = row;
      queue.push(row.id);
    }
  }
  if (!latest || latest.id === rootId) return null;
  return latest;
}

async function loadChainFromSb(sb, parentId) {
  return walkChainToRoot(parentId, (id) => fetchCritiqueRow(sb, id));
}

async function latestReeditFromSb(sb, critiqueId) {
  const row = await latestCompletedDescendant(critiqueId, (id) => fetchCompleteChildren(sb, id));
  return summarizeLatest(row);
}

/** Root (original) and latest complete version in the same tree as clickedId. */
async function latestInTree(clickedId, fetchRow, fetchChildren) {
  if (!clickedId) return { root: null, latest: null };
  const chain = await walkChainToRoot(clickedId, fetchRow);
  const root = chain[0] || null;
  if (!root) return { root: null, latest: null };
  const desc = await latestCompletedDescendant(root.id, fetchChildren);
  return { root, latest: desc || root };
}

async function latestInTreeFromSb(sb, clickedId) {
  return latestInTree(
    clickedId,
    (id) => fetchCritiqueRow(sb, id),
    (id) => fetchCompleteChildren(sb, id)
  );
}

module.exports = {
  CHAIN_MAX,
  clip,
  ukDay,
  compactVersion,
  formatChain,
  tokenEstimate,
  pickReeditParent,
  pickChainEndParent,
  resolveRootAndLatest,
  summarizeLatest,
  fetchCritiqueRow,
  fetchCompleteChildren,
  walkChainToRoot,
  latestCompletedDescendant,
  loadChainFromSb,
  latestReeditFromSb,
  latestInTree,
  latestInTreeFromSb
};
