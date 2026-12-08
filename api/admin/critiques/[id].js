const { getSupabase } = require('../../../lib/photo-critique/supabase');
const { signedReadUrl, deleteWorkingAndCrops } = require('../../../lib/photo-critique/storage');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../../lib/photo-critique/member-auth');
const {
  adminEmailSet,
  fetchTestMemberIds,
  isTestMember,
  plainError,
  retryCount
} = require('../../../lib/photo-critique/critique-admin');
const { lockMemberFeedback } = require('../../../lib/photo-critique/member-feedback');
const { latestInTreeFromSb } = require('../../../lib/photo-critique/reedit-chain');

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('critiques');
  return i >= 0 ? parts[i + 1] : null;
}

async function memberFor(sb, memberId) {
  if (!memberId || memberId === 'live-scenario-admin') return { name: null, email: null };
  const { data } = await sb
    .from('ms_members_cache')
    .select('name, email')
    .eq('member_id', memberId)
    .maybeSingle();
  return { name: data?.name || null, email: data?.email || null };
}

/** Parent summary for a re-edit: title, date and whole-frame image (display → thumb). */
async function parentFor(sb, parentId) {
  if (!parentId) return null;
  const { data: p } = await sb
    .from('critiques')
    .select('id, created_at, intention, critique')
    .eq('id', parentId)
    .maybeSingle();
  if (!p) return null;
  const { data: imgs } = await sb
    .from('critique_images')
    .select('kind, bucket, storage_path, deleted_at')
    .eq('critique_id', parentId)
    .in('kind', ['display', 'thumb']);
  const byKind = {};
  for (const im of imgs || []) { if (!im.deleted_at) byKind[im.kind] = im; }
  const pick = byKind.display || byKind.thumb;
  const image = pick ? await signedReadUrl(sb, pick.bucket, pick.storage_path) : null;
  const s4 = p.critique && p.critique.step4;
  const main_issue = s4 && s4.no_main_issue
    ? 'No main issue'
    : (String(s4?.headline || s4?.body || '').trim() || null);
  return { id: p.id, created_at: p.created_at, title: (p.critique && p.critique.title) || null, image, main_issue };
}

/** Child re-edits (parent_critique_id = this). */
async function reeditsFor(sb, id) {
  const { data } = await sb
    .from('critiques')
    .select('id, created_at, member_feedback, critique')
    .eq('parent_critique_id', id)
    .order('created_at', { ascending: true });
  return (data || []).map((r) => ({
    id: r.id,
    created_at: r.created_at,
    title: (r.critique && r.critique.title) || null
  }));
}

async function verdictFor(sb, critiqueId) {
  if (!critiqueId) return null;
  const { data } = await sb
    .from('critique_reviews')
    .select('verdict, reviewed_at')
    .eq('critique_id', critiqueId)
    .maybeSingle();
  return data || null;
}

async function replacedCritiqueFor(sb, critiqueId) {
  if (!critiqueId) return null;
  const { data } = await sb
    .from('critiques')
    .select('id, created_at, critique')
    .eq('id', critiqueId)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    created_at: data.created_at,
    title: (data.critique && data.critique.title) || null,
    verdict: await verdictFor(sb, data.id)
  };
}

async function latestReplacementFor(sb, critiqueId) {
  if (!critiqueId) return null;
  const { data } = await sb
    .from('critiques')
    .select('id, created_at, critique')
    .eq('replaces_critique_id', critiqueId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    created_at: data.created_at,
    title: (data.critique && data.critique.title) || null,
    verdict: await verdictFor(sb, data.id)
  };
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
  const id = idFromReq(req);
  if (!id) return res.status(400).json({ error: 'id required' });

  if (req.method === 'GET') {
    const { data: critique, error } = await sb.from('critiques').select('*, critique_criteria_versions(version_label)').eq('id', id).maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!critique) return res.status(404).json({ error: 'Not found' });
    const { data: review } = await sb.from('critique_reviews').select('*').eq('critique_id', id).maybeSingle();
    const { data: images } = await sb.from('critique_images').select('*').eq('critique_id', id);
    const urls = {};
    for (const img of images || []) {
      if (img.deleted_at) continue;
      urls[img.kind] = await signedReadUrl(sb, img.bucket, img.storage_path);
    }
    const member = await memberFor(sb, critique.member_id);
    const reedits = await reeditsFor(sb, id);
    const parent = await parentFor(sb, critique.parent_critique_id);
    const tree = await latestInTreeFromSb(sb, critique.id);
    const original = tree.root ? await parentFor(sb, tree.root.id) : null;
    const replaces = await replacedCritiqueFor(sb, critique.replaces_critique_id);
    const replaced_by = await latestReplacementFor(sb, critique.id);
    const testIds = await fetchTestMemberIds(sb);
    const is_test = critique.source === 'test_batch' || critique.source === 'rules_test'
      || isTestMember(critique.member_id, member.email, adminEmailSet(), testIds);
    const retries = retryCount(critique.attempt_log);
    const error_summary = plainError(critique.last_error, critique.attempt_log);
    const { data: member_point_feedback } = await sb
      .from('critique_member_feedback')
      .select('*')
      .eq('critique_id', id)
      .maybeSingle();
    return res.status(200).json({
      critique, review, images: urls, image_rows: images || [], member, reedits, parent, original, replaces, replaced_by,
      is_test, retries, error_summary, member_point_feedback: member_point_feedback || null
    });
  }

  if (req.method === 'PATCH') {
    const body = readBody(req);
    const verdict = body.verdict == null || body.verdict === '' ? null : body.verdict;
    if (verdict != null && !['match', 'partial', 'miss'].includes(verdict)) {
      return res.status(400).json({ error: 'verdict must be match, partial, miss, or null' });
    }
    const payload = {
      critique_id: id,
      verdict,
      finding_marks: body.finding_marks || null,
      missed_notes: body.missed_notes || null,
      gap_tags: body.gap_tags || [],
      annotations: body.annotations || null,
      is_worked_example: !!body.is_worked_example,
      reviewed_at: new Date().toISOString(),
      reviewed_by: auth.email || 'admin'
    };
    const { data, error } = await sb.from('critique_reviews').upsert(payload, { onConflict: 'critique_id' }).select('*').single();
    if (error) return res.status(500).json({ error: error.message });

    const { data: critique } = await sb.from('critiques').select('source').eq('id', id).maybeSingle();
    // Keep test_batch working/crops after review so "Re-run misses" can clone them; only trim members.
    if (critique?.source === 'member') {
      try { await deleteWorkingAndCrops(sb, id); } catch (_e) { /* keep review even if cleanup fails */ }
    }
    try { await lockMemberFeedback(sb, id); } catch (_e) { /* review still saved */ }
    return res.status(200).json({ review: data });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
