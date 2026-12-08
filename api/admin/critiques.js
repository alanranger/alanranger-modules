const { getSupabase } = require('../../lib/photo-critique/supabase');
const { createUploadPlan } = require('../../lib/photo-critique/storage');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const { buildCritiqueListItems, fetchThumbMap } = require('../../lib/photo-critique/critique-admin');
const { monthWhoTiles } = require('../../lib/photo-critique/month-who-tiles');
const { parseAdminListQuery } = require('../../lib/photo-critique/admin-list-query');
const {
  enqueueBatch, prepareBatchChunk, submitBatch, requeueStuckBatch,
  pollAllQueued, pollBatchProvider, rerunMisses
} = require('../../lib/photo-critique/batch');
const { runCritiquePipeline } = require('../../lib/photo-critique/run-critique');
const { claimCritiqueRun, conflictBody } = require('../../lib/photo-critique/claim-run');
const { randomUUID } = require('crypto');

const LIST_SELECT = 'id, created_at, status, source, route, genre, intention, intention_source, member_id, member_feedback, member_feedback_note, member_feedback_at, cost_pence, batch_id, batch_label, parent_critique_id, replaces_critique_id, retest_of, critique, consistency_flags, edited, last_error, critique_reviews(verdict, is_worked_example, reviewed_at)';

function isFailedStatus(r) {
  return r.status === 'failed' || r.status === 'error';
}

/** Complete/reviewed + all test_batch / rules_test rows, plus failed/error (Failed runs tab only on the client). */
function isListable(r) {
  if (isFailedStatus(r)) return true;
  if (r.source === 'rules_test') return true;
  if (r.source === 'test_batch') return true;
  if (r.status === 'complete') return true;
  return !!(r.critique_reviews && (Array.isArray(r.critique_reviews) ? r.critique_reviews.length : true));
}

/** attempt_log is heavy — load it only for failed rows so the list stays under PostgREST limits. */
async function attachFailedLogs(sb, rows) {
  const failedIds = rows.filter(isFailedStatus).map((r) => r.id);
  if (!failedIds.length) return rows;
  const { data: logs } = await sb.from('critiques').select('id, attempt_log, last_error').in('id', failedIds);
  const byId = new Map((logs || []).map((r) => [r.id, r]));
  return rows.map((r) => {
    const extra = byId.get(r.id);
    if (!extra) return r;
    return {
      ...r,
      attempt_log: extra.attempt_log,
      last_error: r.last_error || extra.last_error
    };
  });
}

async function handleThumbsGet(sb, ids, res) {
  const map = await fetchThumbMap(sb, ids);
  return res.status(200).json({ thumbs: Object.fromEntries(map) });
}

async function handleGet(sb, req, res) {
  const { view, ids } = parseAdminListQuery(req);
  if (view === 'thumbs') return handleThumbsGet(sb, ids, res);
  const skipThumbs = view === 'queue';
  const rowsP = sb
    .from('critiques')
    .select(LIST_SELECT)
    .order('created_at', { ascending: false })
    .limit(400);
  const tilesP = skipThumbs ? Promise.resolve(null) : monthWhoTiles(sb).catch(() => null);
  const [{ data: rows, error }, month_who] = await Promise.all([rowsP, tilesP]);
  if (error) return res.status(500).json({ error: error.message });
  const listable = (rows || []).filter(isListable);
  const withLogs = await attachFailedLogs(sb, listable);
  const items = await buildCritiqueListItems(sb, withLogs, { thumbIds: null });
  return res.status(200).json({ items, month_who });
}

function photosFromBody(body) {
  if (Array.isArray(body.photos) && body.photos.length) return body.photos;
  const count = Math.max(1, Math.min(30, Number(body.count) || 1));
  return Array.from({ length: count }, () => ({
    intention: body.intention || null, genre: body.genre || null, edited: !!body.edited, upload_filename: null
  }));
}

/** Create the critique rows + signed upload plans for an admin test batch (one row per photo). */
async function createTestBatch(sb, auth, body, res) {
  const batch_id = randomUUID();
  const batch_label = String(body.batch_label || '').trim() || null;
  const created = [];
  for (const photo of photosFromBody(body)) {
    const intention = String(photo.intention || '').trim() || null;
    const genre = String(photo.genre || '').trim() || null;
    const upload_filename = String(photo.upload_filename || photo.filename || '').trim() || null;
    const { data: critique, error } = await sb.from('critiques').insert({
      member_id: auth.memberId,
      source: 'test_batch',
      batch_id,
      batch_label,
      route: intention ? 'A' : 'B',
      intention,
      genre,
      edited: !!photo.edited,
      upload_filename,
      status: 'uploading'
    }).select('id').single();
    if (error) return res.status(500).json({ error: error.message });
    const uploads = await createUploadPlan(sb, critique.id);
    created.push({ critique_id: critique.id, uploads });
  }
  return res.status(200).json({ batch_id, batch_label, items: created });
}

/** Re-queue a single failed test critique individually via the normal (synchronous) pipeline. */
async function rerunFailed(sb, critiqueId, res) {
  const { data: c } = await sb.from('critiques').select('*').eq('id', critiqueId).maybeSingle();
  if (!c) return res.status(404).json({ error: 'Not found' });
  const claim = await claimCritiqueRun(sb, critiqueId, { status: 'critiquing' }, { fromStatuses: ['failed'] });
  if (!claim.ok) {
    if (claim.already_running) return res.status(409).json(conflictBody(claim));
    return res.status(400).json({ error: 'Cannot rerun', status: claim.status || c.status });
  }
  try {
    const result = await runCritiquePipeline(sb, { ...c, ...claim.row, status: 'critiquing' }, { keepWorking: true });
    return res.status(200).json({ id: critiqueId, status: result.status, cost_pence: result.cost_pence });
  } catch (e) {
    return res.status(500).json({ error: e.message || String(e) });
  }
}

async function handlePost(sb, auth, body, res) {
  if (body.action === 'test_batch') return createTestBatch(sb, auth, body, res);
  if (body.action === 'prepare_batch') {
    if (!body.batch_id) return res.status(400).json({ error: 'batch_id required' });
    const r = await prepareBatchChunk(sb, body.batch_id, body.limit || 5);
    return res.status(200).json(r);
  }
  if (body.action === 'submit_batch' || body.action === 'enqueue_batch') {
    if (!body.batch_id) return res.status(400).json({ error: 'batch_id required' });
    const r = body.action === 'enqueue_batch'
      ? await enqueueBatch(sb, body.batch_id)
      : await submitBatch(sb, body.batch_id);
    return res.status(r.error ? 502 : 200).json(r);
  }
  if (body.action === 'requeue_stuck_batch') {
    if (!body.batch_id) return res.status(400).json({ error: 'batch_id required' });
    const r = await requeueStuckBatch(sb, body.batch_id, body.batch_label);
    return res.status(r.error ? 502 : 200).json(r);
  }
  if (body.action === 'poll_batches') {
    const r = body.provider_id ? await pollBatchProvider(sb, body.provider_id) : await pollAllQueued(sb);
    return res.status(200).json(r);
  }
  if (body.action === 'rerun_misses') {
    if (!body.batch_id) return res.status(400).json({ error: 'batch_id required' });
    const r = await rerunMisses(sb, body.batch_id);
    return res.status(r.error ? 400 : 200).json(r);
  }
  if (body.action === 'rerun_failed') {
    if (!body.critique_id) return res.status(400).json({ error: 'critique_id required' });
    return rerunFailed(sb, body.critique_id, res);
  }
  return res.status(400).json({ error: 'Unknown action' });
}

module.exports = async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 403).json({ error: auth.error || 'Admin required' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  try {
    if (req.method === 'GET') return await handleGet(sb, req, res);
    if (req.method === 'POST') return await handlePost(sb, auth, readBody(req), res);
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 500) });
  }
};
