const {
  validateCritique,
  mockCritique,
  collectOverLength,
  collectUnknownLessons,
  collectNumbersInText,
  normalizeCritiqueEnums,
  normalizeTechniqueLines,
  normalizeAndFixStageVerdicts,
  pointsShortfall
} = require('./schema');
const { runConsistencyPass } = require('./consistency');
const { measureBuffer, downscaleLongEdge, sha1Hex, persistWorkingMeasures } = require('./measure');
const { downloadImage, deleteWorkingAndCrops, saveCropThumbs, saveDisplayCopy, WORKING } = require('./storage');
const { costPenceFromUsage, sumUsage } = require('./pricing');
const {
  callCritiqueSteps,
  callCritiqueFramework,
  mergeCritiqueParts,
  callIntentionsOnly,
  callDetectGenre,
  callCritiqueEditsOnly,
  callCritiqueComparison,
  warmCritiqueCache,
  cacheWarmEnabled,
  isTransientApiError
} = require('./claude-call');
const { softenMovementBlur, mainIssueEditOk, removeComparisonContradictions, applyNoMainIssue, ensureMainIssueEdit } = require('./v26-backstops');
const { loadCalibrationLines, checklistPrompt, checklistEnabled, shapeAfterChecklist } = require('./main-issue-checklist');
const { spendCritiqueCredit } = require('./credits');
const { sendCritiqueFollowup } = require('./followup-mail');
const { withSpendContext, spendContext } = require('./anthropic-logged');
const { compactVersion, loadChainFromSb } = require('./reedit-chain');
const { findAdviceReversals } = require('./advice-reversal');

const DEFAULT_MODEL = 'claude-opus-5-5';

/** Credits debit only when a member critique actually completes. Failed / awaiting never spend. */
function shouldSpendCritiqueCredit(source, status) {
  return (source || 'member') === 'member' && status === 'complete';
}

/** Re-edit comparison is post-processing — failure must not discard an otherwise finished critique. */
async function tryReeditComparison({
  reedit,
  critiqueJson,
  consistencyFlags,
  attempt_log,
  model,
  criteriaText,
  workingBuffer,
  workingJpeg,
  lockedRecord,
  logGate,
  compareFn = callCritiqueComparison
}) {
  if (!reedit) {
    return { critiqueJson, consistencyFlags, attempt_log, skipped: null };
  }
  const childThumbJpeg = workingBuffer
    ? await downscaleLongEdge(workingBuffer, 400)
    : workingJpeg;
  try {
    const cmp = await withRetry(
      () => compareFn({
        model,
        criteriaText,
        reedit,
        data: critiqueJson,
        parentThumbJpeg: reedit.parentThumb || null,
        childThumbJpeg
      }),
      { onAttempt: lockedRecord }
    );
    await logGate;
    let nextJson = { ...critiqueJson, comparison: cmp.data };
    const cmpFix = removeComparisonContradictions(nextJson);
    nextJson = cmpFix.data;
    let flags = consistencyFlags;
    const extraEntries = [];
    if (cmpFix.removed.length) {
      extraEntries.push({
        at: new Date().toISOString(),
        ok: true,
        model,
        comparison_contradiction_removed: cmpFix.removed.map((r) => r.text),
        request_id: null,
        cost_pence: 0,
        tokens_in: 0,
        tokens_out: 0,
        stop_reason: 'comparison_contradiction_removed'
      });
    }
    if (cmpFix.flags.length) {
      flags = [...(flags || []), ...cmpFix.flags];
    }
    return { critiqueJson: nextJson, consistencyFlags: flags, extraEntries, skipEntry: null, skipped: null };
  } catch (e) {
    await logGate;
    const adminDetail = e.message || String(e);
    const skipEntry = {
      at: new Date().toISOString(),
      ok: false,
      phase: 'comparison',
      model,
      error: adminDetail,
      cost_pence: e.cost_pence || 0,
      tokens_in: e.tokens_in || 0,
      tokens_out: e.tokens_out || 0,
      stop_reason: e.stop_reason || 'comparison_failed'
    };
    const flags = [
      ...(consistencyFlags || []),
      { feature: 'comparison_skipped', detail: adminDetail.slice(0, 240) }
    ];
    return { critiqueJson, consistencyFlags: flags, skipEntry, skipped: adminDetail };
  }
}

function sumAttemptLog(log) {
  let cost_pence = 0;
  let tokens_in = 0;
  let tokens_out = 0;
  for (const a of log || []) {
    cost_pence += Number(a.cost_pence) || 0;
    tokens_in += Number(a.tokens_in) || 0;
    tokens_out += Number(a.tokens_out) || 0;
  }
  return {
    cost_pence: Math.round(cost_pence * 100) / 100,
    tokens_in,
    tokens_out
  };
}

async function liveCriteria(sb) {
  const { data, error } = await sb
    .from('critique_criteria_versions')
    .select('id, version_label, full_text, is_live, status, main_issue_checklist')
    .eq('is_live', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('no live criteria version');
  return data;
}

async function loadCriteria(sb, id) {
  const { data, error } = await sb
    .from('critique_criteria_versions')
    .select('id, version_label, full_text, is_live, status, main_issue_checklist')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('criteria version not found');
  return data;
}

/** Use the batch's stored criteria_version_id when every row shares one; else live. */
async function criteriaForBatch(sb, critiques) {
  const ids = [...new Set((critiques || []).map((c) => c.criteria_version_id).filter(Boolean))];
  if (ids.length > 1) throw new Error('batch mixes criteria versions');
  if (ids.length === 1) return loadCriteria(sb, ids[0]);
  return liveCriteria(sb);
}

async function workedExamples(sb, genre, limit = 2) {
  const { circLabelLines } = require('./review-annotations');
  const { data } = await sb
    .from('critique_reviews')
    .select('critique_id, gap_tags, annotations, critiques!inner(id, genre, critique, intention)')
    .eq('is_worked_example', true)
    .order('reviewed_at', { ascending: false })
    .limit(20);
  const rows = data || [];
  const same = rows.filter((r) => r.critiques?.genre && genre && r.critiques.genre === genre);
  const pick = (same.length ? same : rows).slice(0, limit);
  return pick.map((r) => ({
    genre: r.critiques.genre,
    intention: r.critiques.intention,
    critique: r.critiques.critique,
    gap_tags: r.gap_tags,
    circle_labels: circLabelLines(r.annotations)
  }));
}

/** Re-edit context: compared-against parent plus compact chain (oldest first). */
async function loadReeditContext(sb, parentId) {
  if (!parentId) return null;
  const rows = await loadChainFromSb(sb, parentId);
  if (!rows.length) return null;
  const original = rows[0];
  const parent = rows[rows.length - 1];
  const oc = original.critique || {};
  const c = parent.critique || {};
  let parentThumb = null;
  const { data: thumb } = await sb.from('critique_images')
    .select('bucket, storage_path')
    .eq('critique_id', original.id)
    .eq('kind', 'thumb')
    .is('deleted_at', null)
    .maybeSingle();
  if (thumb) {
    try { parentThumb = await downloadImage(sb, thumb.bucket, thumb.storage_path); } catch (_e) { parentThumb = null; }
  }
  const origNoMain = !!(oc.step4 && oc.step4.no_main_issue);
  const lastNoMain = !!(c.step4 && c.step4.no_main_issue);
  return {
    parent_id: parent.id,
    parent_no_main_issue: origNoMain,
    main_issue: origNoMain ? 'No main issue' : (String(oc.step4?.headline || oc.step4?.body || '').trim() || 'not recorded'),
    last_main_issue: lastNoMain ? 'No main issue' : (String(c.step4?.headline || c.step4?.body || '').trim() || 'not recorded'),
    original_when: original.created_at,
    last_when: parent.created_at,
    working: String(oc.step3?.body || c.step3?.body || '').trim() || 'not recorded',
    edits: Array.isArray(c.edits) ? c.edits : [],
    chain: rows.map(compactVersion),
    parentThumb
  };
}

/** Mock comparison for local (no API key) re-edit runs. */
function mockComparison(reedit) {
  const total = Array.isArray(reedit.edits) ? reedit.edits.length : 0;
  if (reedit.parent_no_main_issue) {
    return {
      improved: ['The optional refinements still sit lightly on the photograph.'],
      still_holding: [],
      next_step: 'Keep the same light touch.',
      parent_issue_summary: 'No main issue',
      parent_issue_status: 'fixed',
      since_last: 'The optional refinements still sit lightly.',
      edits_tried: Math.min(total, Math.max(0, total)),
      edits_total: total
    };
  }
  return {
    improved: ['The brightest distraction is less dominant than before.'],
    still_holding: ['The subject could still carry a touch more separation.'],
    next_step: 'One gentle local lift on the subject, then stop.',
    parent_issue_summary: String(reedit.main_issue || '').slice(0, 90),
    parent_issue_status: 'largely_fixed',
    since_last: 'The last version’s main distraction is a little quieter.',
    edits_tried: Math.min(total, Math.max(1, total - 1)),
    edits_total: total
  };
}

async function loadAssets(sb, critiqueId) {
  const { data: images, error } = await sb
    .from('critique_images')
    .select('kind, bucket, storage_path, deleted_at')
    .eq('critique_id', critiqueId)
    .is('deleted_at', null);
  if (error) throw new Error(error.message);
  const byKind = Object.fromEntries((images || []).map((i) => [i.kind, i]));
  if (!byKind.working) throw new Error('working image missing');
  const workingBuf = await downloadImage(sb, byKind.working.bucket, byKind.working.storage_path);
  const crops = [];
  for (let i = 0; i < 9; i += 1) {
    const row = byKind[`crop_${i}`];
    if (!row) throw new Error(`crop_${i} missing`);
    crops.push(await downloadImage(sb, row.bucket, row.storage_path));
  }
  return { workingBuf, crops };
}

function pushAttempt(log, attempt) {
  return [...(log || []), attempt];
}

async function savePartial(sb, critiqueId, fields) {
  const { error } = await sb.from('critiques').update(fields).eq('id', critiqueId);
  if (error) throw new Error(error.message);
}

async function withRetry(fn, { onAttempt } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const out = await fn(attempt);
      if (onAttempt) await onAttempt({ ok: true, attempt, out });
      return out;
    } catch (e) {
      lastErr = e;
      if (onAttempt) await onAttempt({ ok: false, attempt, error: e });
      if (e.stop_reason === 'max_tokens') break;
      if (!isTransientApiError(e) || attempt === 1) break;
    }
  }
  throw lastErr;
}

async function runCritiquePipeline(sb, critique, { keepWorking = false, member = null } = {}) {
  if (!spendContext().critique_id) {
    const { resolveIsTestForSpend } = require('./critique-admin');
    const is_test = await resolveIsTestForSpend(sb, critique);
    return withSpendContext({
      sb,
      critique_id: critique.id,
      memberstack_id: critique.member_id,
      is_test
    }, () => runCritiquePipeline(sb, critique, { keepWorking, member }));
  }
  const model = process.env.CRITIQUE_MODEL || DEFAULT_MODEL;
  const priorLog = Array.isArray(critique.attempt_log) ? critique.attempt_log : [];
  let attempt_log = [...priorLog];
  let usageTotal = {};
  let stop_reason = null;
  let criteria = null;
  let cropBufs = null;
  let workingBuffer = null;

  const totalsFromLog = () => sumAttemptLog(attempt_log);

  const recordAttempt = async ({ ok, attempt, out, error, phase }) => {
    const usage = out?.usage || error?.usage || {};
    usageTotal = sumUsage(usageTotal, usage);
    const entry = {
      at: new Date().toISOString(),
      attempt: attempt + 1,
      ok,
      phase: phase || 'critique',
      model,
      request_id: out?.request_id || error?.request_id || null,
      stop_reason: out?.stop_reason || error?.stop_reason || null,
      tokens_in: out?.tokens_in || ((usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0)),
      tokens_out: out?.tokens_out || (usage.output_tokens || 0),
      cache_read_input_tokens: usage.cache_read_input_tokens || 0,
      cache_creation_input_tokens: usage.cache_creation_input_tokens || 0,
      cost_pence: out?.cost_pence ?? costPenceFromUsage(model, usage),
      error: ok ? null : (error?.message || String(error))
    };
    stop_reason = entry.stop_reason;
    attempt_log = pushAttempt(attempt_log, entry);
    const totals = totalsFromLog();
    await savePartial(sb, critique.id, {
      model,
      tokens_in: totals.tokens_in,
      tokens_out: totals.tokens_out,
      cost_pence: totals.cost_pence,
      stop_reason,
      attempt_log,
      last_error: ok ? null : entry.error
    });
  };

  try {
    criteria = await liveCriteria(sb);
    const assets = await loadAssets(sb, critique.id);
    const { workingBuf, crops } = assets;
    cropBufs = crops;
    workingBuffer = workingBuf;
    const measurements = await measureBuffer(workingBuf);
    await persistWorkingMeasures(sb, critique.id, workingBuf, measurements);
    const reedit = await loadReeditContext(sb, critique.parent_critique_id);

    let critiqueJson;
    let suggested = null;
    let consistencyFlags = null;
    const waitingForIntention = !critique.intention;

    if (model === 'mock' || !process.env.ANTHROPIC_API_KEY) {
      if (waitingForIntention) {
        const mock = mockCritique({ intention: null, genre: critique.genre, route: 'B' });
        suggested = mock.suggested_intentions;
        critiqueJson = {
          technical_gate: { pass: true, notes: 'Mock gate' },
          suggested_intentions: suggested,
          technique_preview: mock.technique_lines.slice(0, 3)
        };
      } else {
        critiqueJson = mockCritique({
          intention: critique.intention,
          genre: critique.genre,
          route: critique.route || 'A'
        });
        if (reedit) critiqueJson.comparison = mockComparison(reedit);
        const mockCons = runConsistencyPass(critiqueJson);
        critiqueJson = mockCons.data;
        consistencyFlags = mockCons.consistency_flags.length ? mockCons.consistency_flags : null;
        if (reedit) {
          const rev = findAdviceReversals(critiqueJson, reedit.chain);
          if (rev.length) consistencyFlags = [...(consistencyFlags || []), ...rev];
        }
      }
      await recordAttempt({
        ok: true,
        attempt: 0,
        out: { usage: {}, tokens_in: 0, tokens_out: 0, cost_pence: 0, stop_reason: 'mock' }
      });
    } else {
      const workingJpeg = await downscaleLongEdge(workingBuf, 2576);

      if (waitingForIntention) {
        const out = await withRetry(
          () => callIntentionsOnly({
            criteriaText: criteria.full_text,
            model,
            genre: critique.genre,
            edited: critique.edited,
            measurements,
            workingJpeg
          }),
          { onAttempt: recordAttempt }
        );
        if (!Array.isArray(out.data.suggested_intentions) || out.data.suggested_intentions.length !== 3) {
          throw new Error('Intentions call must return exactly 3 suggestions');
        }
        suggested = out.data.suggested_intentions;
        critiqueJson = out.data;
      } else {
        const examples = await workedExamples(sb, critique.genre);
        const useList = checklistEnabled(criteria);
        const calLines = useList ? await loadCalibrationLines(sb, sha1Hex(workingBuf)) : [];
        const args = {
          criteriaText: criteria.full_text,
          model,
          intention: critique.intention,
          genre: critique.genre,
          edited: critique.edited,
          measurements,
          workingJpeg,
          cropJpegs: crops,
          examples,
          reedit,
          crop_px: critique.crop_px,
          source_width: critique.source_width,
          source_height: critique.source_height,
          small_file: !!critique.small_file,
          mainIssueChecklist: useList,
          checklistPrompt: useList ? checklistPrompt({ lines: calLines }) : undefined
        };
        // Cache-warm (option a): write the shared prefix once so the parallel A + B
        // calls both read it. Best-effort — a warm failure must not block the critique.
        if (cacheWarmEnabled()) {
          try {
            const warm = await warmCritiqueCache(args);
            await recordAttempt({ ok: true, attempt: 0, out: warm, phase: 'cache_warm' });
          } catch (_e) { /* warm is optional */ }
        }
        let logGate = Promise.resolve();
        const lockedRecord = (info) => {
          logGate = logGate.then(() => recordAttempt(info), () => recordAttempt(info));
          return logGate;
        };
        let outA = null;
        // If one parallel call fails, abort the sibling so we don't keep spending.
        const aborter = new AbortController();
        const withAbort = (fn) => withRetry(
          () => fn({ ...args, signal: aborter.signal }),
          { onAttempt: lockedRecord }
        );
        let outB;
        try {
          const [firstA, firstB] = await Promise.all([
            withAbort(callCritiqueSteps),
            withAbort(callCritiqueFramework)
          ]);
          outA = firstA;
          outB = firstB;
        } catch (e) {
          aborter.abort();
          throw e;
        }
        await logGate;
        critiqueJson = mergeCritiqueParts(outA.data, outB.data);
        let enumNorm = normalizeCritiqueEnums(critiqueJson);
        critiqueJson = enumNorm.data;
        if (enumNorm.fixes.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            enum_normalize: enumNorm.fixes,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'enum_normalize'
          });
        }
        let shortfall = pointsShortfall(critiqueJson);
        if (shortfall) {
          // Retry A1 once — never invent points from body.
          outA = await withRetry(() => callCritiqueSteps(args), { onAttempt: lockedRecord });
          await logGate;
          critiqueJson = mergeCritiqueParts(outA.data, outB.data);
          enumNorm = normalizeCritiqueEnums(critiqueJson);
          critiqueJson = enumNorm.data;
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            a1_points_retry: { reason: shortfall, after: pointsShortfall(critiqueJson) },
            enum_normalize: enumNorm.fixes.length ? enumNorm.fixes : undefined,
            request_id: outA.request_id || null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'a1_points_retry'
          });
          shortfall = pointsShortfall(critiqueJson);
          if (shortfall) {
            throw new Error(`A1 points incomplete after retry: ${shortfall}`);
          }
        }
        let bad = validateCritique(critiqueJson);
        if (bad && !String(bad).startsWith('judgement_areas keyed')) {
          const keys = Object.keys(critiqueJson || {});
          const stepBits = [1, 2, 3, 4].map((n) => {
            const s = critiqueJson[`step${n}`];
            return s ? `step${n}:{q:${s.question_id},areas:${JSON.stringify(s.area_ids)},lesson:${s.lesson_id},body:${Boolean(s.body)}}` : `step${n}:missing`;
          }).join(' ');
          throw new Error(`${bad} | keys=${keys.join(',')} | ${stepBits}`);
        }
        critiqueJson.suggested_intentions = null;

        const { sanitizeCritiqueWhere } = require('./markers');
        critiqueJson = sanitizeCritiqueWhere(critiqueJson);
        const techNorm = normalizeTechniqueLines(critiqueJson.technique_lines);
        critiqueJson.technique_lines = techNorm.lines;
        if (techNorm.fixes.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            technique_normalize: techNorm.fixes,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'technique_normalize'
          });
        }
        const blurFix = softenMovementBlur(critiqueJson, {
          intention: critique.intention,
          measurements
        });
        critiqueJson = blurFix.data;
        if (blurFix.fixes.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            movement_blur_softened: blurFix.fixes,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'movement_blur_softened'
          });
        }
        const nmi = applyNoMainIssue(critiqueJson);
        critiqueJson = nmi.data;
        if (nmi.forcedMain) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'no_main_issue_forced_off'
          });
        }
        if (nmi.repairedLocally) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'no_main_issue_repaired_locally'
          });
        }
        const stageNorm = normalizeAndFixStageVerdicts(critiqueJson);
        critiqueJson = stageNorm.data;
        if (stageNorm.fixes.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            stage_verdict_fixes: stageNorm.fixes,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'stage_verdict_fix'
          });
        }
        const consistency = runConsistencyPass(critiqueJson);
        critiqueJson = consistency.data;
        if (consistency.because_fixes.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            because_repair: consistency.because_fixes,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'because_repair'
          });
        }
        if (consistency.consistency_flags.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            consistency_flags: consistency.consistency_flags,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'consistency_flag'
          });
        }
        consistencyFlags = consistency.consistency_flags.length
          ? consistency.consistency_flags
          : null;
        const shaped = shapeAfterChecklist(critiqueJson);
        critiqueJson = shaped.data;
        if (shaped.check.enforced) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            selected: shaped.check.selected,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'checklist_headline_enforced'
          });
        }
        const noMain = !!(critiqueJson.step4 && critiqueJson.step4.no_main_issue);
        if (!noMain && !mainIssueEditOk(critiqueJson)) {
          try {
            const regen = await callCritiqueEditsOnly({
              model,
              criteriaText: criteria.full_text,
              headline: critiqueJson.step4?.headline || '',
              techniqueLines: critiqueJson.technique_lines,
              edits: critiqueJson.edits || []
            });
            let extra = String(regen.data?.edit || '').trim();
            if (extra) {
              if (!/^main issue:/i.test(extra)) extra = `Main issue: ${extra}`;
              critiqueJson.edits = [extra, ...(critiqueJson.edits || [])].slice(0, 4);
            }
            attempt_log = pushAttempt(attempt_log, {
              at: new Date().toISOString(),
              ok: true,
              model,
              request_id: regen.request_id || null,
              cost_pence: regen.cost_pence || 0,
              tokens_in: regen.tokens_in || 0,
              tokens_out: regen.tokens_out || 0,
              stop_reason: 'main_issue_edit_added'
            });
          } catch (e) {
            attempt_log = pushAttempt(attempt_log, {
              at: new Date().toISOString(),
              ok: false,
              model,
              error: e.message || String(e),
              cost_pence: e.cost_pence || 0,
              tokens_in: 0,
              tokens_out: 0,
              stop_reason: 'main_issue_edit_added'
            });
          }
        }
        if (!noMain && !mainIssueEditOk(critiqueJson)) {
          const localEdit = ensureMainIssueEdit(critiqueJson);
          critiqueJson = localEdit.data;
          if (localEdit.repaired) {
            attempt_log = pushAttempt(attempt_log, {
              at: new Date().toISOString(),
              ok: true,
              model,
              request_id: null,
              cost_pence: 0,
              tokens_in: 0,
              tokens_out: 0,
              stop_reason: 'no_main_issue_repaired_locally'
            });
          }
        }
        {
          const cmpOut = await tryReeditComparison({
            reedit,
            critiqueJson,
            consistencyFlags,
            attempt_log,
            model,
            criteriaText: criteria.full_text,
            workingBuffer,
            workingJpeg,
            lockedRecord,
            logGate
          });
          critiqueJson = cmpOut.critiqueJson;
          consistencyFlags = cmpOut.consistencyFlags;
          for (const extra of cmpOut.extraEntries || []) {
            attempt_log = pushAttempt(attempt_log, extra);
          }
          if (cmpOut.skipEntry) attempt_log = pushAttempt(attempt_log, cmpOut.skipEntry);
        }
        if (reedit) {
          const rev = findAdviceReversals(critiqueJson, reedit.chain);
          if (rev.length) {
            consistencyFlags = [...(consistencyFlags || []), ...rev];
            attempt_log = pushAttempt(attempt_log, {
              at: new Date().toISOString(),
              ok: true,
              model,
              consistency_flags: rev,
              request_id: null,
              cost_pence: 0,
              tokens_in: 0,
              tokens_out: 0,
              stop_reason: 'advice_reversal'
            });
          }
        }
        bad = validateCritique(critiqueJson);
        if (bad) throw new Error(bad);

        const overs = collectOverLength(critiqueJson);
        if (overs.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            over_length: overs,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'over_length'
          });
        }
        const unknownLessons = collectUnknownLessons(critiqueJson);
        if (unknownLessons.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            unknown_lessons: unknownLessons,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'unknown_lesson'
          });
        }
        const numberHits = collectNumbersInText(critiqueJson);
        if (numberHits.length) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: true,
            model,
            numbers_in_text: numberHits,
            request_id: null,
            cost_pence: 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'numbers_in_text'
          });
        }
      }

      if (!critique.genre) {
        try {
          const genreOut = await withRetry(
            () => callDetectGenre({ model, workingJpeg }),
            { onAttempt: recordAttempt }
          );
          critiqueJson.detected_genre = String(genreOut.data?.detected_genre || '').trim() || null;
        } catch (e) {
          attempt_log = pushAttempt(attempt_log, {
            at: new Date().toISOString(),
            ok: false,
            phase: 'detect_genre',
            model,
            error: e.message || String(e),
            cost_pence: e.cost_pence || 0,
            tokens_in: 0,
            tokens_out: 0,
            stop_reason: 'detect_genre_skipped'
          });
          critiqueJson.detected_genre = critiqueJson.detected_genre || 'Other';
          consistencyFlags = [
            ...(consistencyFlags || []),
            { feature: 'detect_genre_skipped', detail: String(e.message || e).slice(0, 240) }
          ];
        }
      }
    }

    if (!critique.genre && (model === 'mock' || !process.env.ANTHROPIC_API_KEY)) {
      critiqueJson.detected_genre = critiqueJson.detected_genre || 'Landscape';
    }

    const totals = totalsFromLog();
    const patch = {
      measurements,
      working_jpeg_sha1: sha1Hex(workingBuf),
      critique: waitingForIntention
        ? {
            technical_gate: critiqueJson.technical_gate || null,
            technique_lines: critiqueJson.technique_preview || critiqueJson.technique_lines || null,
            suggested_intentions: suggested
          }
        : critiqueJson,
      criteria_version_id: criteria.id,
      model,
      tokens_in: totals.tokens_in,
      tokens_out: totals.tokens_out,
      cost_pence: totals.cost_pence,
      route: critique.intention ? (critique.route || 'A') : 'B',
      suggested_intentions: waitingForIntention ? suggested : null,
      status: waitingForIntention ? 'awaiting_intention' : 'complete',
      last_error: null,
      stop_reason,
      attempt_log,
      consistency_flags: waitingForIntention ? null : consistencyFlags,
      main_issue_candidates: waitingForIntention ? null : (critiqueJson.main_issue_candidates || null)
    };
    if (!critique.genre) {
      patch.genre = String(critiqueJson.detected_genre || 'Other').trim() || 'Other';
    }

    const { error } = await sb.from('critiques').update(patch).eq('id', critique.id);
    if (error) throw new Error(error.message);

    const source = critique.source || 'member';
    if (shouldSpendCritiqueCredit(source, patch.status)) {
      await spendCritiqueCredit(sb, {
        memberId: critique.member_id,
        critiqueId: critique.id,
        member
      });
    }
    if (!keepWorking && source === 'member' && patch.status === 'complete' && cropBufs) {
      await saveCropThumbs(sb, critique.id, cropBufs);
      if (workingBuffer) await saveDisplayCopy(sb, critique.id, workingBuffer);
      await deleteWorkingAndCrops(sb, critique.id);
    }
    if (source === 'member' && patch.status === 'complete') {
      setImmediate(() => {
        sendCritiqueFollowup(sb, critique.id).catch(() => {});
      });
    }

    return { ...critique, ...patch, criteria };
  } catch (e) {
    const totals = totalsFromLog();
    await savePartial(sb, critique.id, {
      status: 'failed',
      last_error: e.message || String(e),
      stop_reason: e.stop_reason || stop_reason,
      model,
      tokens_in: totals.tokens_in,
      tokens_out: totals.tokens_out,
      cost_pence: totals.cost_pence,
      attempt_log
    });
    throw e;
  }
}

module.exports = {
  runCritiquePipeline,
  tryReeditComparison,
  shouldSpendCritiqueCredit,
  liveCriteria,
  loadCriteria,
  criteriaForBatch,
  workedExamples,
  loadAssets,
  sumAttemptLog,
  DEFAULT_MODEL,
  WORKING,
  isTransientApiError
};
