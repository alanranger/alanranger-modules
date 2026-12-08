const crypto = require('crypto');
const { signedReadUrl } = require('./storage');
const { latestInTreeFromSb } = require('./reedit-chain');
const { appAbs, PATHS } = require('../site-urls');

const PUBLIC_CRITIQUE_COLS = [
  'id', 'status', 'created_at', 'intention', 'intention_source', 'critique',
  'source_width', 'upload_filename', 'parent_critique_id', 'edited', 'route', 'genre'
].join(', ');

function newToken() {
  return crypto.randomBytes(16).toString('base64url');
}

function sharePageUrl(token) {
  return appAbs(`${PATHS.CRITIQUE_TOOL}/share/${encodeURIComponent(token)}`);
}

async function activeShare(sb, critiqueId) {
  const { data, error } = await sb
    .from('critique_shares')
    .select('id, token, created_at, revoked_at')
    .eq('critique_id', critiqueId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function createOrReuseShare(sb, critiqueId, adminMemberId) {
  const existing = await activeShare(sb, critiqueId);
  if (existing) {
    return { token: existing.token, url: sharePageUrl(existing.token), reused: true };
  }
  const token = newToken();
  const { error } = await sb.from('critique_shares').insert({
    critique_id: critiqueId,
    token,
    created_by: adminMemberId
  });
  if (error) throw new Error(error.message);
  return { token, url: sharePageUrl(token), reused: false };
}

async function revokeShare(sb, critiqueId) {
  const { error } = await sb
    .from('critique_shares')
    .update({ revoked_at: new Date().toISOString() })
    .eq('critique_id', critiqueId)
    .is('revoked_at', null);
  if (error) throw new Error(error.message);
}

async function loadShareRow(sb, token) {
  const t = String(token || '').trim();
  if (!t) return null;
  const { data, error } = await sb
    .from('critique_shares')
    .select('id, critique_id, revoked_at')
    .eq('token', t)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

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
}

async function imageUrls(sb, critiqueId) {
  const { data: images } = await sb
    .from('critique_images')
    .select('kind, bucket, storage_path, deleted_at')
    .eq('critique_id', critiqueId);
  const urls = {};
  for (const img of images || []) {
    if (img.deleted_at) continue;
    urls[img.kind] = await signedReadUrl(sb, img.bucket, img.storage_path);
  }
  return urls;
}

/** Member-shaped payload without PII or admin/cost fields. */
async function publicCritiquePayload(sb, critiqueId) {
  const { data: critique, error } = await sb
    .from('critiques')
    .select(PUBLIC_CRITIQUE_COLS)
    .eq('id', critiqueId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!critique || critique.status !== 'complete') return null;

  const urls = await imageUrls(sb, critiqueId);
  const parent = await parentSummary(sb, critique.parent_critique_id);
  const tree = await latestInTreeFromSb(sb, critique.id);
  const original = tree.root ? await parentSummary(sb, tree.root.id) : null;
  const chain_end = tree.latest ? {
    id: tree.latest.id,
    created_at: tree.latest.created_at,
    title: (tree.latest.critique && tree.latest.critique.title) || null,
    intention: tree.latest.intention || null
  } : null;

  return { critique, images: urls, parent, original, chain_end };
}

module.exports = {
  newToken,
  sharePageUrl,
  activeShare,
  createOrReuseShare,
  revokeShare,
  loadShareRow,
  publicCritiquePayload,
  PUBLIC_CRITIQUE_COLS
};