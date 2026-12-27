/** Shared server-side helpers for the admin critique list + detail. */

const { signedReadUrl } = require('./storage');
const { pointFeedbackRank } = require('./member-feedback');

const LIVE_SCENARIO_ADMIN = 'live-scenario-admin';
const TEST_MEMBER_IDS_KEY = 'critique_test_member_ids';

/** Parse the JSON array stored in academy_config.value_text into a string[]. */
function parseTestMemberIds(valueText) {
  if (!valueText) return [];
  try {
    const parsed = JSON.parse(valueText);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((v) => String(v || '').trim()).filter(Boolean);
  } catch (_e) {
    return [];
  }
}

/** Admin-editable list of test member ids (memberstack ids) from academy_config. */
async function fetchTestMemberIds(sb) {
  try {
    const { data } = await sb
      .from('academy_config')
      .select('value_text')
      .eq('key', TEST_MEMBER_IDS_KEY)
      .maybeSingle();
    return new Set(parseTestMemberIds(data && data.value_text));
  } catch (_e) {
    return new Set();
  }
}

/** Add or remove a member id from the test list; returns the new sorted array. */
async function setTestMemberId(sb, memberId, isTest) {
  const id = String(memberId || '').trim();
  if (!id) throw new Error('memberId required');
  const current = await fetchTestMemberIds(sb);
  if (isTest) current.add(id);
  else current.delete(id);
  const next = [...current].sort();
  const { error } = await sb.from('academy_config').upsert({
    key: TEST_MEMBER_IDS_KEY,
    value_text: JSON.stringify(next),
    description: 'Memberstack ids whose critiques count as test (not real members)',
    updated_at: new Date().toISOString()
  }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
  return next;
}

/** Playwright throwaway members (pw-q… / pw-debug-…). Never count as real clients. */
function isPlaywrightTestMember(memberId) {
  return String(memberId || '').startsWith('pw-');
}

function isDemoMemberId(memberId) {
  return String(memberId || '').startsWith('demo_');
}

/** Classify a member id as test: Playwright pw-*, demo invite, admin email, live-scenario, or seeded test id. */
function isTestMember(memberId, email, admins, testIds) {
  if (isPlaywrightTestMember(memberId)) return true;
  if (isDemoMemberId(memberId)) return true;
  if (memberId === LIVE_SCENARIO_ADMIN) return true;
  if (testIds && testIds.has(memberId)) return true;
  return admins.has(String(email || '').toLowerCase());
}

function adminEmailSet() {
  return new Set(
    (process.env.ADMIN_EMAILS || 'info@alanranger.com,marketing@alanranger.com')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

/** One-line main issue from the critique JSON (first sentence of step 4). */
function mainIssueLine(critiqueJson) {
  const body = critiqueJson && critiqueJson.step4 ? critiqueJson.step4.body : '';
  if (!body) return '';
  let s = String(body).split('. ')[0].trim();
  s = s.replace(/^the main issue is\s*/i, '').replace(/[:.]$/, '').trim();
  if (!s) return '';
  if (s.length > 80) s = `${s.slice(0, 79).trim()}…`;
  return s;
}

/** Normalise the embedded critique_reviews relation (array or object). */
function reviewOf(row) {
  const r = row && row.critique_reviews;
  if (Array.isArray(r)) return r[0] || null;
  return r || null;
}

function isRulesTestSource(source) {
  return source === 'rules_test';
}

/** A row is a test row when it is a test batch, an admin/test member, or the smoke account. */
function isTestRow(row, memberMap, admins, testIds) {
  if (isRulesTestSource(row.source)) return true;
  if (row.source === 'test_batch') return true;
  const email = (memberMap.get(row.member_id) || {}).email || '';
  return isTestMember(row.member_id, email, admins, testIds);
}

/** Classify spend logging — same rules as admin list tiles (not api_spend_log.is_test). */
async function resolveIsTestForSpend(sb, critique) {
  if (!critique) return true;
  if (isRulesTestSource(critique.source)) return true;
  if (critique.source === 'test_batch') return true;
  const admins = adminEmailSet();
  const testIds = await fetchTestMemberIds(sb);
  const memberMap = await fetchMemberMap(sb, [critique.member_id]);
  const email = (memberMap.get(critique.member_id) || {}).email || '';
  return isTestMember(critique.member_id, email, admins, testIds);
}

async function fetchMemberMap(sb, memberIds) {
  const map = new Map();
  const ids = [...new Set(memberIds.filter((id) => id && id !== LIVE_SCENARIO_ADMIN))];
  if (!ids.length) return map;
  const { data } = await sb
    .from('ms_members_cache')
    .select('member_id, name, email')
    .in('member_id', ids);
  for (const m of data || []) map.set(m.member_id, { name: m.name, email: m.email });
  return map;
}

async function fetchThumbMap(sb, critiqueIds) {
  const map = new Map();
  if (!critiqueIds.length) return map;
  const { data } = await sb
    .from('critique_images')
    .select('critique_id, bucket, storage_path, deleted_at')
    .in('critique_id', critiqueIds)
    .eq('kind', 'thumb');
  for (const img of data || []) {
    if (img.deleted_at) continue;
    map.set(img.critique_id, img);
  }
  const entries = [...map.entries()];
  const out = new Map();
  const n = 8;
  for (let i = 0; i < entries.length; i += n) {
    const chunk = entries.slice(i, i + n);
    const urls = await Promise.all(chunk.map(([, img]) => signedReadUrl(sb, img.bucket, img.storage_path)));
    chunk.forEach(([id], j) => { if (urls[j]) out.set(id, urls[j]); });
  }
  return out;
}

/** Plain one-line error for the Failed runs tab (no request ids / schema dumps). */
function plainError(lastError, attemptLog) {
  const fromLog = Array.isArray(attemptLog)
    ? [...attemptLog].reverse().find((a) => a && !a.ok && a.error)
    : null;
  const raw = String(lastError || (fromLog && fromLog.error) || '').trim();
  if (!raw) return 'Failed (no error stored)';
  if (/credit balance is too low/i.test(raw)) return 'AI credit balance too low';
  if (/compiled grammar is too large/i.test(raw)) return 'Compiled grammar too large';
  if (/minItems/i.test(raw)) return 'Schema minItems not supported by the API';
  if (/max_tokens/i.test(raw)) return 'Model reply was cut off (max_tokens)';
  if (/step\s*2\.?points/i.test(raw) && /need/i.test(raw)) {
    const m = raw.match(/step\s*2\.?points[^\n|]*/i);
    return (m ? m[0] : raw).replace(/\s+/g, ' ').trim().slice(0, 120);
  }
  const first = raw.split('|')[0].trim();
  return first.replace(/\s*\(request_id:[^)]+\)/gi, '').slice(0, 140);
}

/** Count real AI retries only (not enum_normalize / consistency markers / parallel A+B pair). */
function retryCount(attemptLog) {
  if (!Array.isArray(attemptLog) || !attemptLog.length) return 0;
  let n = 0;
  for (const a of attemptLog) {
    if (!a) continue;
    if (a.stop_reason === 'a1_points_retry') n += 1;
    const paid = Number(a.cost_pence) > 0 || Number(a.tokens_in) > 0;
    if (paid && Number(a.attempt) > 1) n += 1;
  }
  return n;
}

async function fetchPointFeedbackMap(sb, ids) {
  const map = new Map();
  if (!ids.length) return map;
  const { data } = await sb
    .from('critique_member_feedback')
    .select('critique_id, usefulness, point_marks, submitted_at, locked_at')
    .in('critique_id', ids);
  for (const r of data || []) map.set(r.critique_id, r);
  return map;
}

/** Turn raw critique rows into admin-list items (member name/email, main issue, thumb). */
async function buildCritiqueListItems(sb, rows, opts = {}) {
  const admins = adminEmailSet();
  const testIds = await fetchTestMemberIds(sb);
  const memberMap = await fetchMemberMap(sb, rows.map((r) => r.member_id));
  const allIds = rows.map((r) => r.id);
  const thumbIds = opts.thumbIds === null ? [] : (opts.thumbIds || allIds);
  const thumbMap = await fetchThumbMap(sb, thumbIds);
  const pointMap = await fetchPointFeedbackMap(sb, rows.map((r) => r.id));
  const latestReplacementById = new Map();
  for (const row of rows) {
    const replacedId = row.replaces_critique_id || null;
    if (!replacedId) continue;
    const prev = latestReplacementById.get(replacedId);
    if (!prev || String(row.created_at || '') > String(prev.created_at || '')) {
      latestReplacementById.set(replacedId, { id: row.id, created_at: row.created_at });
    }
  }
  return rows.map((row) => {
    const review = reviewOf(row);
    const member = memberMap.get(row.member_id) || {};
    const replacement = latestReplacementById.get(row.id) || null;
    return {
      id: row.id,
      created_at: row.created_at,
      status: row.status,
      source: row.source,
      route: row.route || null,
      genre: row.genre || null,
      intention: row.intention || null,
      intention_source: row.intention_source || null,
      member_id: row.member_id,
      member_name: member.name || null,
      member_email: member.email || null,
      is_test: isTestRow(row, memberMap, admins, testIds),
      is_rules_test: isRulesTestSource(row.source),
      batch_id: row.batch_id || null,
      batch_label: row.batch_label || null,
      parent_critique_id: row.parent_critique_id || null,
      replaces_critique_id: row.replaces_critique_id || null,
      latest_replacement_id: replacement ? replacement.id : null,
      cost_pence: row.cost_pence != null ? Number(row.cost_pence) : null,
      edited: !!row.edited,
      title: (row.critique && row.critique.title) || null,
      main_issue: mainIssueLine(row.critique),
      consistency_flags: Array.isArray(row.consistency_flags) ? row.consistency_flags : null,
      member_feedback: row.member_feedback || null,
      member_feedback_note: row.member_feedback_note || null,
      member_feedback_at: row.member_feedback_at || null,
      point_feedback: pointMap.get(row.id) || null,
      point_feedback_rank: pointFeedbackRank(pointMap.get(row.id)),
      thumb_url: thumbMap.get(row.id) || null,
      reviewed: !!(review && review.verdict),
      in_progress: !!(review && !review.verdict),
      verdict: review ? review.verdict : null,
      is_worked_example: review ? !!review.is_worked_example : false,
      reviewed_at: review ? (review.reviewed_at || null) : null,
      last_error: row.last_error || null,
      error_summary: plainError(row.last_error, row.attempt_log),
      retries: retryCount(row.attempt_log),
      stuck: (row.status === 'uploading' || row.status === 'queued')
        && row.created_at
        && Date.now() - Date.parse(row.created_at) > 15 * 60 * 1000
    };
  });
}

module.exports = {
  LIVE_SCENARIO_ADMIN,
  TEST_MEMBER_IDS_KEY,
  adminEmailSet,
  mainIssueLine,
  reviewOf,
  isRulesTestSource,
  isTestRow,
  isPlaywrightTestMember,
  isDemoMemberId,
  isTestMember,
  resolveIsTestForSpend,
  parseTestMemberIds,
  fetchTestMemberIds,
  setTestMemberId,
  fetchMemberMap,
  fetchThumbMap,
  buildCritiqueListItems,
  plainError,
  retryCount
};
