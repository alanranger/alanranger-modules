const { getSupabase } = require('../../lib/photo-critique/supabase');
const { signedReadUrl } = require('../../lib/photo-critique/storage');
const { buildFeedbackUpdate } = require('../../lib/photo-critique/feedback-note');
const {
  requireVerifiedMember,
  canAccessCritique,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const { memberFacingRunError } = require('../../lib/photo-critique/member-errors');
const { latestInTreeFromSb } = require('../../lib/photo-critique/reedit-chain');

/**
 * Static sibling routes that must not be captured by this [id] handler.
 * Use static require() so Vercel/webpack bundles each handler (dynamic require maps break).
 */
const RESERVED = {
  session: require('./session'),
  list: require('./list'),
  run: require('./run'),
  'upload-urls': require('./upload-urls'),
  'choose-intention': require('./choose-intention'),
  'pick-intention': require('./pick-intention'),
  'create-session': require('./create-session'),
  'cleanup-failed': require('./cleanup-failed'),
  'admin-credits': require('./admin-credits'),
  share: require('./share/[token]')
};
const shareAdmin = require('./[id]/share');

function idFromReq(req) {
  if (req.query?.id) return req.query.id;
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean);
  const i = parts.indexOf('photo-critique');
  return i >= 0 ? parts[i + 1] : null;
}

function isAdminSharePath(req) {
  return /\/photo-critique\/[^/]+\/share\/?$/.test(String(req.url || '').split('?')[0]);
}

module.exports = async (req, res) => {
  const id = idFromReq(req);
  if (id && RESERVED[id]) {
    // Safety net only — static sibling files should win in routing.
    return RESERVED[id](req, res);
  }
  if (isAdminSharePath(req)) return shareAdmin(req, res);

  try { res.setHeader('x-ar-route', 'api/photo-critique/[id].js'); } catch (_e) { /* ignore */ }
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  if (!id) return res.status(400).json({ error: 'id required' });

  if (req.method === 'POST' && String(req.url || '').includes('/feedback')) {
    const body = readBody(req);
    const built = buildFeedbackUpdate(body);
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error });
    const { data: row } = await sb.from('critiques').select('id, member_id').eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!canAccessCritique(auth, row)) return res.status(403).json({ error: 'Forbidden' });
    const { error } = await sb.from('critiques').update(built.update).eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  // Soft-hide from Previous critiques only — no credit refund, critiqued_total unchanged.
  if (req.method === 'DELETE') {
    const { data: row, error: findErr } = await sb
      .from('critiques')
      .select('id, member_id, member_hidden_at')
      .eq('id', id)
      .maybeSingle();
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!canAccessCritique(auth, row)) return res.status(403).json({ error: 'Forbidden' });
    if (!row.member_hidden_at) {
      const { error } = await sb
        .from('critiques')
        .update({ member_hidden_at: new Date().toISOString() })
        .eq('id', id);
      if (error) return res.status(500).json({ error: error.message });
    }
    return res.status(200).json({ ok: true, hidden: true });
  }

  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { data: critique, error } = await sb.from('critiques').select('*').eq('id', id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!critique) return res.status(404).json({ error: 'Not found' });
  if (!canAccessCritique(auth, critique)) return res.status(403).json({ error: 'Forbidden' });

  const { data: images } = await sb
    .from('critique_images')
    .select('kind, bucket, storage_path, deleted_at')
    .eq('critique_id', id);
  const urls = {};
  for (const img of images || []) {
    if (img.deleted_at) continue;
    urls[img.kind] = await signedReadUrl(sb, img.bucket, img.storage_path);
  }

  const parent = await parentSummary(sb, critique.parent_critique_id);
  const tree = await latestInTreeFromSb(sb, critique.id);
  const original = tree.root ? await parentSummary(sb, tree.root.id) : null;
  const chain_end = tree.latest ? {
    id: tree.latest.id,
    created_at: tree.latest.created_at,
    title: (tree.latest.critique && tree.latest.critique.title) || null,
    intention: tree.latest.intention || null
  } : null;
  const memberRow = { ...critique };
  if (memberRow.status === 'failed' && memberRow.last_error) {
    memberRow.last_error = memberFacingRunError(memberRow.last_error);
  }
  return res.status(200).json({ critique: memberRow, images: urls, parent, original, chain_end });
};

/** For re-edits: the immediate parent's title, date and whole-frame image (display → thumb). */
async function parentSummary(sb, parentId) {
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
  return {
    id: p.id,
    created_at: p.created_at,
    title: (p.critique && p.critique.title) || null,
    image,
    main_issue
  };
};
