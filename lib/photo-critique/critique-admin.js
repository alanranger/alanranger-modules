/** Shared server-side helpers for the admin critique list + detail. */

const { signedReadUrl } = require('./storage');

const LIVE_SCENARIO_ADMIN = 'live-scenario-admin';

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

/** A row is a test row when it is an admin email, the smoke account, or a seeded batch. */
function isTestRow(row, memberMap, admins) {
  if (row.source === 'test_batch') return true;
  if (row.member_id === LIVE_SCENARIO_ADMIN) return true;
  const email = (memberMap.get(row.member_id) || {}).email || '';
  return admins.has(String(email).toLowerCase());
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
  const out = new Map();
  for (const [id, img] of map.entries()) {
    out.set(id, await signedReadUrl(sb, img.bucket, img.storage_path));
  }
  return out;
}

/** Turn raw critique rows into admin-list items (member name/email, main issue, thumb). */
async function buildCritiqueListItems(sb, rows) {
  const admins = adminEmailSet();
  const memberMap = await fetchMemberMap(sb, rows.map((r) => r.member_id));
  const thumbMap = await fetchThumbMap(sb, rows.map((r) => r.id));
  return rows.map((row) => {
    const review = reviewOf(row);
    const member = memberMap.get(row.member_id) || {};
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
      is_test: isTestRow(row, memberMap, admins),
      cost_pence: row.cost_pence != null ? Number(row.cost_pence) : null,
      title: (row.critique && row.critique.title) || null,
      main_issue: mainIssueLine(row.critique),
      member_feedback: row.member_feedback || null,
      member_feedback_note: row.member_feedback_note || null,
      member_feedback_at: row.member_feedback_at || null,
      thumb_url: thumbMap.get(row.id) || null,
      reviewed: !!review,
      verdict: review ? review.verdict : null,
      is_worked_example: review ? !!review.is_worked_example : false
    };
  });
}

module.exports = {
  LIVE_SCENARIO_ADMIN,
  adminEmailSet,
  mainIssueLine,
  reviewOf,
  isTestRow,
  fetchMemberMap,
  buildCritiqueListItems
};
