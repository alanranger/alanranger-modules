/**
 * Anthropic Message Batches for ADMIN TEST BATCHES ONLY (50% price). Members never use batch mode.
 *
 * Flow: admin creates test_batch critiques (status 'uploading') → uploads photos → enqueueBatch()
 * resolves genre/intention for blank photos (cheap synchronous calls), builds the A + B structured
 * requests per photo, and submits ONE Message Batch. Critiques go to status 'queued'. A poller
 * (cron or light status check) calls pollAllQueued() → applies results, logs the ACTUAL batch cost,
 * and marks any failed item 'failed' (re-queueable). rerunMisses() clones a batch's Partial/Miss
 * photos into a fresh batch against the current live criteria, linked to their parents.
 */
const { randomUUID } = require('crypto');
const { measureBuffer, downscaleLongEdge, persistWorkingMeasures } = require('./measure');
const {
  validateCritique,
  normalizeCritiqueEnums,
  normalizeTechniqueLines,
  normalizeAndFixStageVerdicts
} = require('./schema');
const { runConsistencyPass } = require('./consistency');
const { softenMovementBlur, mainIssueEditOk, applyNoMainIssue, ensureMainIssueEdit, repairMainIssueShape, demoteMainAreas } = require('./v26-backstops');
const { costPenceFromUsage } = require('./pricing');
const {
  buildCritiqueRequest, parseJsonText, mergeCritiqueParts,
  callIntentionsOnly, callDetectGenre,
  STEPS_SYSTEM, STEPS_FINAL, FRAMEWORK_SYSTEM, FRAMEWORK_FINAL,
  critiqueAStepsSchema, critiqueBSchema, FULL_MAX_TOKENS, B_MAX_TOKENS
} = require('./claude-call');
const { checklistPrompt, applyChecklistSelection } = require('./main-issue-checklist');
const { criteriaForBatch, workedExamples, loadAssets, sumAttemptLog, DEFAULT_MODEL } = require('./run-critique');
const {
  withSpendContext,
  createMessageBatch,
  retrieveMessageBatch,
  resultsMessageBatch,
  logMessageUsage
} = require('./anthropic-logged');

function syncEntry(model, phase, out) {
  const u = out.usage || {};
  return {
    at: new Date().toISOString(), ok: true, phase, model,
    request_id: out.request_id || null, stop_reason: out.stop_reason || 'end_turn',
    tokens_in: out.tokens_in || ((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)),
    tokens_out: out.tokens_out || (u.output_tokens || 0),
    cache_read_input_tokens: u.cache_read_input_tokens || 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens || 0,
    cost_pence: out.cost_pence != null ? out.cost_pence : costPenceFromUsage(model, u),
    error: null
  };
}

function batchEntry(model, usage, requestId, part) {
  const u = usage || {};
  return {
    at: new Date().toISOString(), ok: true, phase: `batch_${part}`, model,
    request_id: requestId || null, stop_reason: 'end_turn',
    tokens_in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
    tokens_out: u.output_tokens || 0,
    cache_read_input_tokens: u.cache_read_input_tokens || 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens || 0,
    cost_pence: costPenceFromUsage(model, u, { batch: true }),
    error: null
  };
}

/** Resolve a blank genre (detect) and blank intention (Route B → first suggestion) before batching.
 *  These small calls run live (not batch-discounted); the two big A + B calls are what the batch saves. */
async function resolveIntentGenre(sb, critique, base, model) {
  const log = [];
  const patch = {};
  if (!critique.genre) {
    const g = await callDetectGenre({ model, workingJpeg: base.workingJpeg });
    log.push(syncEntry(model, 'genre', g));
    patch.genre = String((g.data && g.data.detected_genre) || 'Other').trim() || 'Other';
  }
  const genre = patch.genre || critique.genre;
  let intention = critique.intention;
  let intention_source = critique.intention_source || (intention ? 'own_upload' : null);
  if (!intention) {
    let suggestions = [];
    try {
      const out = await callIntentionsOnly({ criteriaText: base.criteriaText, model, genre, edited: base.edited, measurements: base.measurements, workingJpeg: base.workingJpeg });
      log.push(syncEntry(model, 'intentions', out));
      suggestions = Array.isArray(out.data && out.data.suggested_intentions) ? out.data.suggested_intentions : [];
    } catch (e) {
      log.push({ at: new Date().toISOString(), ok: false, phase: 'intentions', model, error: String(e.message || e).slice(0, 200), cost_pence: 0, tokens_in: 0, tokens_out: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
    }
    intention = suggestions[0] || 'A clear, well-seen photograph with one obvious subject';
    intention_source = suggestions.length ? 'suggested_1' : 'suggested_fallback';
    patch.suggested_intentions = suggestions;
    patch.route = 'B';
  }
  patch.intention = intention;
  patch.intention_source = intention_source;
  const prior = Array.isArray(critique.attempt_log) ? critique.attempt_log : [];
  patch.attempt_log = log.length ? [...prior, ...log] : prior;
  const totals = sumAttemptLog(patch.attempt_log);
  patch.cost_pence = totals.cost_pence;
  patch.tokens_in = totals.tokens_in;
  patch.tokens_out = totals.tokens_out;
  await sb.from('critiques').update(patch).eq('id', critique.id);
  return { genre, intention, intention_source };
}

function isBatchPrepComplete(critique) {
  return !!(String(critique.genre || '').trim() && String(critique.intention || '').trim());
}

/** Genre/intention sync calls for one uploading row (chunkable; skips if already resolved). */
async function prepareOneCritique(sb, critique, criteria, model) {
  if (isBatchPrepComplete(critique)) return { skipped: true };
  const { workingBuf, crops } = await loadAssets(sb, critique.id);
  const measurements = await measureBuffer(workingBuf);
  await persistWorkingMeasures(sb, critique.id, workingBuf, measurements);
  const workingJpeg = await downscaleLongEdge(workingBuf, 2576);
  const base = {
    criteriaText: criteria.full_text, model, measurements, workingJpeg, cropJpegs: crops,
    edited: !!critique.edited
  };
  await withSpendContext({
    sb,
    critique_id: critique.id,
    memberstack_id: critique.member_id,
    is_test: true,
    call_kind: critique.source === 'rules_test' ? 'rules_test' : undefined
  }, () => resolveIntentGenre(sb, critique, base, model));
  return { skipped: false };
}

/** Resolve genre/intention for up to `limit` photos still at status uploading in a batch. */
async function prepareBatchChunk(sb, batchId, limit = 5, model = DEFAULT_MODEL) {
  const { data: critiques } = await sb.from('critiques').select('*').eq('batch_id', batchId).eq('status', 'uploading');
  const criteria = await criteriaForBatch(sb, critiques);
  const needPrep = (critiques || []).filter((c) => !isBatchPrepComplete(c));
  const chunk = needPrep.slice(0, Math.max(1, Math.min(10, Number(limit) || 5)));
  let prepared = 0;
  let failed = 0;
  for (const c of chunk) {
    try {
      const r = await prepareOneCritique(sb, c, criteria, model);
      if (!r.skipped) prepared += 1;
    } catch (e) {
      await markFailed(sb, c.id, `prepare: ${e.message}`);
      failed += 1;
    }
  }
  const { data: left } = await sb.from('critiques').select('genre, intention, status').eq('batch_id', batchId).eq('status', 'uploading');
  const remaining = (left || []).filter((c) => !isBatchPrepComplete(c)).length;
  return { prepared, failed, remaining, uploading: (left || []).length };
}

function batchSpendCtx(sb, critique) {
  return {
    sb,
    critique_id: critique.id,
    memberstack_id: critique.member_id,
    is_test: true,
    call_kind: critique.source === 'rules_test' ? 'rules_test' : undefined
  };
}

async function buildPhotoRequests(sb, critique, criteria, model) {
  const { workingBuf, crops } = await loadAssets(sb, critique.id);
  const measurements = await measureBuffer(workingBuf);
  await persistWorkingMeasures(sb, critique.id, workingBuf, measurements);
  const workingJpeg = await downscaleLongEdge(workingBuf, 2576);
  const base = { criteriaText: criteria.full_text, model, measurements, workingJpeg, cropJpegs: crops, edited: !!critique.edited };
  let genre;
  let intention;
  if (isBatchPrepComplete(critique)) {
    genre = critique.genre;
    intention = critique.intention;
  } else {
    const resolved = await withSpendContext(batchSpendCtx(sb, critique), () =>
      resolveIntentGenre(sb, critique, base, model));
    genre = resolved.genre;
    intention = resolved.intention;
  }
  const examples = await workedExamples(sb, genre);
  const args = { ...base, intention, genre, examples };
  const mk = (schema, instruction, maxTokens = FULL_MAX_TOKENS) => buildCritiqueRequest({
    model, criteriaText: criteria.full_text, args, instruction, schema, maxTokens
  });
  // custom_id must match ^[a-zA-Z0-9_-]{1,64}$ (no colon); UUIDs have no underscore so "_" is a safe separator.
  return [
    { custom_id: `${critique.id}_A`, params: mk(critiqueAStepsSchema(null, { checklist: true }), `${STEPS_SYSTEM}\n\n${checklistPrompt(critique.retest_of || critique.id)}\n\n${STEPS_FINAL}`) },
    { custom_id: `${critique.id}_B`, params: mk(critiqueBSchema(null), `${FRAMEWORK_SYSTEM}\n\n${FRAMEWORK_FINAL}`, B_MAX_TOKENS) }
  ];
}

async function markFailed(sb, critiqueId, message) {
  await sb.from('critiques').update({ status: 'failed', last_error: String(message).slice(0, 500) }).eq('id', critiqueId);
  return { ok: false, error: message };
}

/** Submit prepped 'uploading' critiques to one Anthropic Message Batch. Skips failed rows (call prepareBatchChunk first). */
async function submitBatch(sb, batchId, model = DEFAULT_MODEL, criteriaOverride = null) {
  const { data: critiques } = await sb.from('critiques').select('*').eq('batch_id', batchId).eq('status', 'uploading');
  const criteria = criteriaOverride || await criteriaForBatch(sb, critiques);
  const notReady = (critiques || []).filter((c) => c.status === 'uploading' && !isBatchPrepComplete(c));
  if (notReady.length) {
    return {
      provider_id: null, queued: 0,
      error: `${notReady.length} photo(s) still need genre/intention prep — call prepare_batch in chunks first`
    };
  }
  const requests = [];
  const ok = [];
  for (const c of critiques || []) {
    try {
      const reqs = await buildPhotoRequests(sb, c, criteria, model);
      requests.push(...reqs);
      ok.push(c.id);
    } catch (e) { await markFailed(sb, c.id, `enqueue: ${e.message}`); }
  }
  if (!requests.length) return { provider_id: null, queued: 0, failed: (critiques || []).length };
  let batch;
  const rulesTest = (ok.length && critiques) ? (critiques.find((c) => ok.includes(c.id))?.source === 'rules_test') : false;
  try {
    batch = await withSpendContext({ sb, is_test: true, call_kind: rulesTest ? 'rules_test' : 'batch_submit' }, () =>
      createMessageBatch({ requests }, { sb, call_kind: rulesTest ? 'rules_test' : 'batch_submit', is_test: true }));
  } catch (e) {
    const msg = (e && e.error && e.error.error && e.error.error.message) || (e && e.message) || String(e);
    for (const id of ok) await markFailed(sb, id, `batch create: ${msg}`);
    return { provider_id: null, queued: 0, error: msg };
  }
  await sb.from('critiques').update({ status: 'queued', batch_provider_id: batch.id, batch_mode: 'anthropic_batch', criteria_version_id: criteria.id, model, last_error: null }).in('id', ok);
  return { provider_id: batch.id, queued: ok.length, requests: requests.length };
}

/** Used by rerunMisses; prepares in chunks then submits (may approach serverless time limit on large batches). */
async function enqueueBatch(sb, batchId, model = DEFAULT_MODEL) {
  let remaining = 1;
  for (let guard = 0; remaining > 0 && guard < 12; guard += 1) {
    const prep = await prepareBatchChunk(sb, batchId, 5, model);
    remaining = prep.remaining;
  }
  return submitBatch(sb, batchId, model);
}

/** Re-label stuck test-batch rows and reset failed → uploading (keeps partial prep / attempt_log). Client then prepare + submit in chunks. */
async function requeueStuckBatch(sb, batchId, batchLabel) {
  const label = String(batchLabel || '').trim();
  if (label) {
    await sb.from('critiques').update({ batch_label: label }).eq('batch_id', batchId);
  }
  await sb.from('critiques').update({
    status: 'uploading', last_error: null, batch_provider_id: null, batch_mode: null
  }).eq('batch_id', batchId).eq('status', 'failed');
  const { data } = await sb.from('critiques').select('id').eq('batch_id', batchId).eq('status', 'uploading');
  return { batch_id: batchId, batch_label: label || null, uploading: (data || []).length };
}

function describeResult(r) {
  if (!r) return 'batch item missing';
  if (r.type === 'errored') return `batch error: ${(r.error && r.error.error && r.error.error.message) || (r.error && r.error.type) || 'unknown'}`;
  return `batch ${r.type}`;
}

function softBatchValidate(merged, bad) {
  if (!bad) return true;
  if (String(bad).startsWith('judgement_areas keyed')) return true;
  const n = Array.isArray(merged && merged.step2 && merged.step2.points) ? merged.step2.points.length : 0;
  if (/step2\.points need/.test(String(bad)) && n >= 1) return true;
  return false;
}

async function applyBatchResult(sb, critiqueId, parts) {
  const { data: c } = await sb.from('critiques').select('model, status, attempt_log, intention, measurements').eq('id', critiqueId).single();
  if (!c) return { ok: false, error: 'not found' };
  if (c.status !== 'queued') return { ok: true, skipped: true }; // already applied (idempotent re-poll)
  const model = c.model || DEFAULT_MODEL;
  const a = parts.A;
  const b = parts.B;
  if (!a || !b || a.type !== 'succeeded' || b.type !== 'succeeded') {
    return markFailed(sb, critiqueId, describeResult(a && a.type !== 'succeeded' ? a : b));
  }
  try {
    let merged = mergeCritiqueParts(parseJsonText(a.message), parseJsonText(b.message));
    merged = normalizeCritiqueEnums(merged).data;
    let bad = validateCritique(merged);
    if (bad && !softBatchValidate(merged, bad)) {
      return markFailed(sb, critiqueId, `batch validate: ${bad}`);
    }
    merged.suggested_intentions = null;
    const { sanitizeCritiqueWhere } = require('./markers');
    merged = sanitizeCritiqueWhere(merged);
    const techNorm = normalizeTechniqueLines(merged.technique_lines);
    merged.technique_lines = techNorm.lines;
    const blurFix = softenMovementBlur(merged, {
      intention: c.intention,
      measurements: c.measurements
    });
    merged = blurFix.data;
    const nmi = applyNoMainIssue(merged);
    merged = nmi.data;
    if (!nmi.noMainIssue && !mainIssueEditOk(merged)) {
      merged = ensureMainIssueEdit(merged).data;
    }
    const stageNorm = normalizeAndFixStageVerdicts(merged);
    merged = stageNorm.data;
    const consistency = runConsistencyPass(merged);
    merged = consistency.data;
    const check = applyChecklistSelection(merged);
    merged = check.data;
    if (check.applied && merged.step4?.no_main_issue) {
      const edits = Array.isArray(merged.edits) ? [...merged.edits] : [];
      if (edits[0] && !/^refinement:/i.test(String(edits[0]))) {
        edits[0] = `Refinement: ${String(edits[0]).replace(/^main issue:\s*/i, '')}`;
      }
      merged = {
        ...merged,
        edits,
        main_issue_stage: 'none',
        judgement_areas: demoteMainAreas(merged.judgement_areas)
      };
    } else if (check.applied && !merged.step4?.no_main_issue) {
      merged = repairMainIssueShape(merged).data;
      if (!mainIssueEditOk(merged)) merged = ensureMainIssueEdit(merged).data;
    }
    bad = validateCritique(merged);
    if (bad && !softBatchValidate(merged, bad)) {
      return markFailed(sb, critiqueId, `batch validate post-fix: ${bad}`);
    }
    const prior = Array.isArray(c.attempt_log) ? c.attempt_log : [];
    const log = [...prior, batchEntry(model, a.message.usage, a.message.id, 'A'), batchEntry(model, b.message.usage, b.message.id, 'B')];
    if (nmi.forcedMain) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'no_main_issue_forced_off',
        cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    if (nmi.repairedLocally) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'no_main_issue_repaired_locally',
        cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    if (consistency.because_fixes.length) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'because_repair',
        because_repair: consistency.because_fixes, cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    if (consistency.consistency_flags.length) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'consistency_flag',
        consistency_flags: consistency.consistency_flags, cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    if (techNorm.fixes.length) {
      log.push({
        at: new Date().toISOString(), ok: true, phase: 'technique_normalize', model,
        technique_normalize: techNorm.fixes, request_id: null, stop_reason: 'technique_normalize',
        tokens_in: 0, tokens_out: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_pence: 0, error: null
      });
    }
    if (blurFix.fixes.length) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'movement_blur_softened',
        movement_blur_softened: blurFix.fixes, cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    if (stageNorm.fixes.length) {
      log.push({
        at: new Date().toISOString(), ok: true, phase: 'stage_verdict_fix', model,
        stage_verdict_fixes: stageNorm.fixes, request_id: null, stop_reason: 'stage_verdict_fix',
        tokens_in: 0, tokens_out: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_pence: 0, error: null
      });
    }
    if (check.enforced) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'checklist_headline_enforced',
        selected: check.selected, cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    if (!merged.step4?.no_main_issue && !mainIssueEditOk(merged)) {
      log.push({
        at: new Date().toISOString(), ok: true, stop_reason: 'main_issue_edit_missing',
        cost_pence: 0, tokens_in: 0, tokens_out: 0
      });
    }
    const totals = sumAttemptLog(log);
    await sb.from('critiques').update({
      critique: merged, status: 'complete', tokens_in: totals.tokens_in, tokens_out: totals.tokens_out,
      cost_pence: totals.cost_pence, attempt_log: log, last_error: null, stop_reason: 'end_turn',
      consistency_flags: consistency.consistency_flags.length ? consistency.consistency_flags : null,
      main_issue_candidates: merged.main_issue_candidates || null
    }).eq('id', critiqueId);
    const { data: row } = await sb.from('critiques').select('id, member_id, source').eq('id', critiqueId).maybeSingle();
    const callKind = row?.source === 'rules_test' ? 'rules_test' : 'batch_A';
    const callKindB = row?.source === 'rules_test' ? 'rules_test' : 'batch_B';
    try {
      await logMessageUsage({
        sb,
        critique_id: critiqueId,
        memberstack_id: row?.member_id || null,
        is_test: true,
        call_kind: callKind,
        model,
        usage: a.message.usage || {},
        request_id: a.message.id || null,
        batch: true
      });
      await logMessageUsage({
        sb,
        critique_id: critiqueId,
        memberstack_id: row?.member_id || null,
        is_test: true,
        call_kind: callKindB,
        model,
        usage: b.message.usage || {},
        request_id: b.message.id || null,
        batch: true
      });
    } catch {
      /* spend log must not block batch apply */
    }
    return { ok: true };
  } catch (e) { return markFailed(sb, critiqueId, `batch parse: ${e.message}`); }
}

async function pollBatchProvider(sb, providerId) {
  const batch = await retrieveMessageBatch(providerId, { sb });
  if (batch.processing_status !== 'ended') {
    return { provider_id: providerId, status: batch.processing_status, counts: batch.request_counts };
  }
  const stream = await resultsMessageBatch(providerId, { sb });
  const byId = {};
  for await (const item of stream) {
    const idx = item.custom_id.lastIndexOf('_');
    const cid = item.custom_id.slice(0, idx);
    const part = item.custom_id.slice(idx + 1);
    (byId[cid] = byId[cid] || {})[part] = item.result;
  }
  let applied = 0;
  let failed = 0;
  for (const [cid, parts] of Object.entries(byId)) {
    const r = await applyBatchResult(sb, cid, parts);
    if (r && r.ok) applied += 1; else failed += 1;
  }
  return { provider_id: providerId, status: 'ended', applied, failed, counts: batch.request_counts };
}

async function pollAllQueued(sb) {
  const { data } = await sb.from('critiques').select('batch_provider_id').eq('status', 'queued').not('batch_provider_id', 'is', null);
  const ids = [...new Set((data || []).map((r) => r.batch_provider_id).filter(Boolean))];
  const batches = [];
  for (const pid of ids) {
    try { batches.push(await pollBatchProvider(sb, pid)); } catch (e) { batches.push({ provider_id: pid, error: e.message }); }
  }
  return { polled: ids.length, batches };
}

function verdictOf(row) {
  const r = row.critique_reviews;
  const v = Array.isArray(r) ? (r[0] || {}) : (r || {});
  return v.verdict || null;
}

async function cloneAssets(sb, parentId, newId) {
  const { data: imgs } = await sb.from('critique_images').select('kind, bucket, storage_path').eq('critique_id', parentId).is('deleted_at', null);
  const rows = [];
  let hasWorking = false;
  for (const img of imgs || []) {
    if (!(img.kind === 'working' || img.kind === 'thumb' || /^crop_\d+$/.test(img.kind))) continue;
    const toPath = `${newId}/${img.kind}.jpg`;
    const { error } = await sb.storage.from(img.bucket).copy(img.storage_path, toPath);
    if (error) throw new Error(`clone ${img.kind}: ${error.message}`);
    if (img.kind === 'working') hasWorking = true;
    rows.push({ critique_id: newId, kind: img.kind, bucket: img.bucket, storage_path: toPath });
  }
  if (!hasWorking) throw new Error('original image no longer stored');
  if (rows.length) await sb.from('critique_images').insert(rows);
  return rows.length;
}

async function nextRerun(sb, baseLabel) {
  const { data } = await sb.from('critiques').select('batch_label').ilike('batch_label', `${baseLabel} — rerun %`);
  let max = 0;
  for (const r of data || []) {
    const m = String(r.batch_label).match(/ — rerun (\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

/** Re-queue a batch's Partial + Miss critiques into a new "{label} — rerun N" batch (live criteria). */
async function rerunMisses(sb, batchId, model = DEFAULT_MODEL) {
  const { data: rows } = await sb.from('critiques')
    .select('id, batch_label, intention, genre, edited, member_id, upload_filename, critique_reviews(verdict)')
    .eq('batch_id', batchId);
  const misses = (rows || []).filter((r) => ['partial', 'miss'].includes(verdictOf(r)));
  if (!misses.length) return { error: 'No partial/miss critiques to re-run in this batch' };
  const baseLabel = String((rows.find((r) => r.batch_label) || {}).batch_label || 'Batch').replace(/ — rerun \d+$/, '');
  const n = await nextRerun(sb, baseLabel);
  const newLabel = `${baseLabel} — rerun ${n}`;
  const newBatchId = randomUUID();
  const newIds = [];
  for (const p of misses) {
    const { data: child, error } = await sb.from('critiques').insert({
      member_id: p.member_id, source: 'test_batch', batch_id: newBatchId, batch_label: newLabel,
      replaces_critique_id: p.id, intention: p.intention, genre: p.genre, edited: p.edited,
      upload_filename: p.upload_filename || null,
      route: p.intention ? 'A' : 'B', status: 'uploading'
    }).select('id').single();
    if (error) continue;
    await cloneAssets(sb, p.id, child.id);
    newIds.push(child.id);
  }
  const enq = await enqueueBatch(sb, newBatchId, model);
  return { new_batch_id: newBatchId, label: newLabel, reran: newIds.length, ...enq };
}

module.exports = {
  enqueueBatch,
  prepareBatchChunk,
  submitBatch,
  markFailed,
  requeueStuckBatch,
  isBatchPrepComplete,
  pollBatchProvider,
  pollAllQueued,
  applyBatchResult,
  rerunMisses,
  cloneAssets,
  verdictOf
};
