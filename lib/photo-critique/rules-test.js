/** Draft-criteria re-tests: clone originals, batch on a non-live version, compare. */
const { randomUUID } = require('crypto');
const { loadCriteria, DEFAULT_MODEL } = require('./run-critique');
const { cloneAssets, prepareBatchChunk, submitBatch } = require('./batch');
const { reviewOf } = require('./critique-admin');

function rulesTestLabel(versionLabel, at = new Date()) {
  const when = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(at);
  return `Rules test ${versionLabel} ${when}`;
}

function bangList(points) {
  return (points || [])
    .filter((p) => p && p.status === 'warn')
    .map((p) => ({ label: p.label || null, text: p.text || '' }));
}

function stageShort(verdicts) {
  const v = verdicts || {};
  return {
    see: v.see?.verdict || v.see || null,
    feel: v.feel?.verdict || v.feel || null,
    technique: v.technique?.verdict || v.technique || null
  };
}

function snapshotOf(critique, review) {
  const c = critique || {};
  const noMain = !!(c.step4 && c.step4.no_main_issue);
  return {
    main_issue: noMain ? 'No main issue' : (String(c.step4?.headline || '').trim() || null),
    bang_points: {
      see: bangList(c.step2 && c.step2.points),
      feel: bangList(c.step3 && c.step3.points),
      technique: bangList(c.technique_lines)
    },
    edits: Array.isArray(c.edits) ? c.edits : [],
    stage_verdicts: stageShort(c.stage_verdicts),
    admin_verdict: review?.verdict || null,
    finding_marks: review?.finding_marks || [],
    comments: review?.missed_notes || null,
    gap_tags: review?.gap_tags || [],
    cost_pence: null
  };
}

function runStatusOf(statuses) {
  if (!statuses.length) return 'failed';
  const done = statuses.filter((s) => s === 'complete').length;
  const bad = statuses.filter((s) => s === 'failed' || s === 'error').length;
  if (done === statuses.length) return 'complete';
  if (done + bad === statuses.length) return 'failed';
  return 'queued';
}

function inclVatGbp(excl) {
  return Math.round(Number(excl || 0) * 1.2 * 100) / 100;
}

async function startTestDraft(sb, opts) {
  const version = await loadCriteria(sb, opts.criteriaVersionId);
  if (version.is_live || version.status !== 'draft') {
    throw new Error('criteria version must be a draft (not live)');
  }
  const ids = [...new Set((opts.critiqueIds || []).map(String).filter(Boolean))].slice(0, 30);
  if (!ids.length) throw new Error('critique_ids required');
  const { data: originals, error } = await sb
    .from('critiques')
    .select('id, intention, intention_source, genre, edited, route, upload_filename, model')
    .in('id', ids);
  if (error) throw new Error(error.message);
  if ((originals || []).length !== ids.length) throw new Error('one or more critiques not found');
  const batch_id = randomUUID();
  const batch_label = rulesTestLabel(version.version_label);
  const model = opts.model || originals[0].model || DEFAULT_MODEL;
  const created = [];
  for (const p of originals) {
    const { data: child, error: insErr } = await sb.from('critiques').insert({
      member_id: opts.adminMemberId,
      source: 'rules_test',
      retest_of: p.id,
      batch_id,
      batch_label,
      criteria_version_id: version.id,
      intention: p.intention,
      intention_source: p.intention_source,
      genre: p.genre,
      edited: !!p.edited,
      upload_filename: p.upload_filename || null,
      route: p.intention ? (p.route || 'A') : 'B',
      status: 'uploading',
      model
    }).select('id').single();
    if (insErr) throw new Error(insErr.message);
    await cloneAssets(sb, p.id, child.id);
    created.push({ id: child.id, retest_of: p.id });
  }
  return {
    batch_id,
    batch_label,
    criteria_version_id: version.id,
    items: created,
    count: created.length
  };
}

async function startRulesTest(sb, auth, body) {
  const created = await startTestDraft(sb, {
    criteriaVersionId: body.criteria_version_id,
    critiqueIds: body.critique_ids,
    adminMemberId: auth.memberId,
    model: body.model
  });
  if (body.submit === false) return created;
  const prep = await prepareBatchChunk(sb, created.batch_id, 10);
  if (prep.remaining) {
    return { ...created, prep, provider_id: null, queued: 0, error: 'photos still need genre/intention' };
  }
  const submitted = await submitBatch(sb, created.batch_id);
  return { ...created, prep, ...submitted };
}

async function loadTestRun(sb, batchId) {
  const { data: kids, error } = await sb
    .from('critiques')
    .select('id, status, cost_pence, retest_of, batch_label, batch_id, criteria_version_id, critique, last_error')
    .eq('batch_id', batchId)
    .eq('source', 'rules_test');
  if (error) throw new Error(error.message);
  const rows = kids || [];
  const origIds = rows.map((k) => k.retest_of).filter(Boolean);
  let origs = [];
  if (origIds.length) {
    const { data, error: oErr } = await sb
      .from('critiques')
      .select('id, critique, critique_reviews(verdict, finding_marks, missed_notes, gap_tags, reviewed_at, reviewed_by)')
      .in('id', origIds);
    if (oErr) throw new Error(oErr.message);
    origs = data || [];
  }
  const origMap = new Map(origs.map((o) => [o.id, o]));
  const pairs = rows.map((k) => {
    const o = origMap.get(k.retest_of) || {};
    const original = snapshotOf(o.critique, reviewOf(o));
    const retest = snapshotOf(k.critique, null);
    retest.cost_pence = k.cost_pence != null ? Number(k.cost_pence) : null;
    return {
      original_id: k.retest_of,
      original_critique_id: k.retest_of,
      retest_id: k.id,
      retest_critique_id: k.id,
      status: k.status,
      retest_status: k.status,
      last_error: k.last_error || null,
      original,
      retest
    };
  });
  const statuses = rows.map((k) => k.status);
  const ids = rows.map((k) => k.id);
  let spend_gbp = 0;
  if (ids.length) {
    const { data: spend } = await sb.from('api_spend_log').select('cost_gbp').in('critique_id', ids);
    spend_gbp = (spend || []).reduce((s, r) => s + (Number(r.cost_gbp) || 0), 0);
  }
  const pence = rows.reduce((s, k) => s + (Number(k.cost_pence) || 0), 0);
  const excl = spend_gbp || pence / 100;
  const state = runStatusOf(statuses);
  const complete = statuses.filter((s) => s === 'complete').length;
  const failed = statuses.filter((s) => s === 'failed' || s === 'error').length;
  const queued = statuses.filter((s) => s === 'queued' || s === 'uploading').length;
  return {
    batch_id: batchId,
    batch_label: rows[0]?.batch_label || null,
    criteria_version_id: rows[0]?.criteria_version_id || null,
    run_status: state,
    photos: rows.length,
    complete,
    failed,
    queued,
    cost_pence: pence,
    cost_gbp_excl_vat: Math.round(excl * 100) / 100,
    cost_gbp_incl_vat: inclVatGbp(excl),
    run: {
      state,
      done: complete,
      total: rows.length,
      queued,
      failed,
      cost_gbp_excl_vat: Math.round(excl * 100) / 100,
      cost_gbp_incl_vat: inclVatGbp(excl)
    },
    pairs
  };
}

function rulesTestRunStatus(sb, batchId) {
  return loadTestRun(sb, batchId);
}

function buildRulesTestCompare(sb, batchId) {
  return loadTestRun(sb, batchId);
}

module.exports = {
  rulesTestLabel,
  bangList,
  snapshotOf,
  runStatusOf,
  inclVatGbp,
  startTestDraft,
  startRulesTest,
  loadTestRun,
  rulesTestRunStatus,
  buildRulesTestCompare
};
