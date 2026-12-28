const crypto = require('crypto');
const sharp = require('sharp');
const { emailPublicThumbUrl } = require('../site-urls');

const WORKING = 'critique-working';
const THUMBS = 'critique-thumbs';
const EMAIL_PUBLIC = 'critique-email-public';
const CROP_KINDS = Array.from({ length: 9 }, (_, i) => `crop_${i}`);
const CROP_REGIONS = [
  'top-left', 'top-centre', 'top-right',
  'mid-left', 'centre', 'mid-right',
  'bottom-left', 'bottom-centre', 'bottom-right'
];

function pathFor(critiqueId, kind) {
  return `${critiqueId}/${kind}.jpg`;
}

function cropThumbKind(i) {
  return `crop_thumb_${i}`;
}

function cropRegionLabel(i) {
  return CROP_REGIONS[i] || `region-${i}`;
}

async function createUploadPlan(sb, critiqueId) {
  const items = [
    { kind: 'working', bucket: WORKING },
    { kind: 'thumb', bucket: THUMBS },
    ...CROP_KINDS.map((kind) => ({ kind, bucket: WORKING }))
  ];
  const uploads = [];
  const rows = [];
  for (const item of items) {
    const storage_path = pathFor(critiqueId, item.kind);
    const { data, error } = await sb.storage.from(item.bucket).createSignedUploadUrl(storage_path);
    if (error) throw new Error(`signed upload ${item.kind}: ${error.message}`);
    uploads.push({
      kind: item.kind,
      bucket: item.bucket,
      storage_path,
      token: data.token,
      path: data.path,
      signedUrl: data.signedUrl
    });
    rows.push({ critique_id: critiqueId, kind: item.kind, storage_path, bucket: item.bucket });
  }
  const { error: insErr } = await sb.from('critique_images').insert(rows);
  if (insErr) throw new Error(insErr.message);
  return uploads;
}

async function downloadImage(sb, bucket, storage_path) {
  const { data, error } = await sb.storage.from(bucket).download(storage_path);
  if (error) throw new Error(`download ${storage_path}: ${error.message}`);
  const ab = await data.arrayBuffer();
  return Buffer.from(ab);
}

async function signedReadUrl(sb, bucket, storage_path, expires = 3600) {
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(storage_path, expires);
  if (error) return null;
  return data?.signedUrl || null;
}

/**
 * Persist each 100% crop (already ≤1024px) so the grid can shrink them and
 * the lightbox can zoom 100–400% at real pixel size. kind = crop_thumb_N.
 */
async function saveCropThumbs(sb, critiqueId, cropBuffers) {
  const rows = [];
  let totalBytes = 0;
  for (let i = 0; i < cropBuffers.length; i += 1) {
    const region = cropRegionLabel(i);
    const kind = cropThumbKind(i);
    const storage_path = `${critiqueId}/thumbs/${kind}-${region}.jpg`;
    const buf = await sharp(cropBuffers[i], { failOn: 'none' })
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    totalBytes += buf.length;
    const { error: upErr } = await sb.storage.from(THUMBS).upload(storage_path, buf, {
      contentType: 'image/jpeg',
      upsert: true
    });
    if (upErr) throw new Error(`crop thumb upload ${kind}: ${upErr.message}`);
    rows.push({
      critique_id: critiqueId,
      kind,
      storage_path,
      bucket: THUMBS
    });
  }
  if (rows.length) {
    await sb.from('critique_images').delete().eq('critique_id', critiqueId).like('kind', 'crop_thumb_%');
    const { error: insErr } = await sb.from('critique_images').insert(rows);
    if (insErr) {
      await sb.storage.from(THUMBS).remove(rows.map((r) => r.storage_path));
      throw new Error(insErr.message);
    }
  }
  return {
    count: rows.length,
    total_bytes: totalBytes,
    avg_kb: rows.length ? Math.round((totalBytes / rows.length) / 1024 * 10) / 10 : 0
  };
}

const DISPLAY_LONG_EDGE = 4000;

/** JPEG kept for Zoom after the working file is deleted. Long edge 4000, never enlarged. */
async function makeDisplayCopy(workingBuf) {
  const buf = await sharp(workingBuf, { failOn: 'none' })
    .rotate()
    .resize({
      width: DISPLAY_LONG_EDGE,
      height: DISPLAY_LONG_EDGE,
      fit: 'inside',
      withoutEnlargement: true
    })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
  const meta = await sharp(buf).metadata();
  return {
    buf,
    width: meta.width || 0,
    height: meta.height || 0,
    bytes: buf.length
  };
}

/**
 * Persist a Zoom-ready display copy (4000px long edge) before deleting working/crops.
 * kind = display. Returns { bytes, kb, width, height }.
 */
async function saveDisplayCopy(sb, critiqueId, workingBuf) {
  const storage_path = `${critiqueId}/display.jpg`;
  const made = await makeDisplayCopy(workingBuf);
  const { error: upErr } = await sb.storage.from(THUMBS).upload(storage_path, made.buf, {
    contentType: 'image/jpeg',
    upsert: true
  });
  if (upErr) throw new Error(`display upload: ${upErr.message}`);
  await sb.from('critique_images').delete().eq('critique_id', critiqueId).eq('kind', 'display');
  const { error: insErr } = await sb.from('critique_images').insert({
    critique_id: critiqueId,
    kind: 'display',
    storage_path,
    bucket: THUMBS
  });
  if (insErr) throw new Error(insErr.message);
  return {
    bytes: made.bytes,
    kb: Math.round((made.bytes / 1024) * 10) / 10,
    width: made.width,
    height: made.height
  };
}

async function listPrefix(sb, bucket, prefix) {
  const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error) return [];
  const paths = [];
  for (const entry of data || []) {
    const full = prefix ? `${prefix}/${entry.name}` : entry.name;
    const isFolder = entry.id == null && !entry.metadata;
    if (isFolder) paths.push(...await listPrefix(sb, bucket, full));
    else paths.push(full);
  }
  return paths;
}

async function ensureEmailThumb(sb, critiqueId) {
  if (!critiqueId) return null;
  const { data: existing } = await sb.from('critique_images')
    .select('storage_path').eq('critique_id', critiqueId).eq('kind', 'email_thumb').maybeSingle();
  if (existing && existing.storage_path) return emailPublicThumbUrl(existing.storage_path.replace(/^thumbs\//, ''));
  const { data: src } = await sb.from('critique_images')
    .select('bucket,storage_path').eq('critique_id', critiqueId).eq('kind', 'thumb').maybeSingle();
  if (!src) return null;
  const buf = await downloadImage(sb, src.bucket || THUMBS, src.storage_path);
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
  const storage_path = `thumbs/${name}`;
  const { error: upErr } = await sb.storage.from(EMAIL_PUBLIC).upload(storage_path, buf, {
    contentType: 'image/jpeg', upsert: false
  });
  if (upErr) throw new Error(upErr.message);
  await sb.from('critique_images').insert({
    critique_id: critiqueId, kind: 'email_thumb', bucket: EMAIL_PUBLIC, storage_path
  });
  return emailPublicThumbUrl(name);
}

/** Remove every storage object under this critique id in both buckets, then image rows. */
async function purgeCritiqueStorage(sb, critiqueId) {
  if (!critiqueId) throw new Error('critiqueId required');
  const removed = [];
  const { data: rows } = await sb.from('critique_images').select('bucket,storage_path').eq('critique_id', critiqueId);
  for (const row of rows || []) {
    if (!row.bucket || !row.storage_path) continue;
    await sb.storage.from(row.bucket).remove([row.storage_path]);
    removed.push({ bucket: row.bucket, path: row.storage_path });
  }
  for (const bucket of [WORKING, THUMBS]) {
    const paths = await listPrefix(sb, bucket, critiqueId);
    for (let i = 0; i < paths.length; i += 50) {
      const chunk = paths.slice(i, i + 50);
      if (chunk.length) await sb.storage.from(bucket).remove(chunk);
      for (const p of chunk) removed.push({ bucket, path: p });
    }
  }
  await sb.from('critique_images').delete().eq('critique_id', critiqueId);
  return removed;
}

async function deleteCritiqueAndStorage(sb, critiqueId) {
  const { data: row } = await sb.from('critiques').select('member_id').eq('id', critiqueId).maybeSingle();
  if (row && (String(row.member_id || '').startsWith('pw-') || String(row.member_id || '').startsWith('demo_'))) {
    await sb.from('api_spend_log').update({ is_test: true }).eq('critique_id', critiqueId);
    await sb.from('api_spend_log').update({ is_test: true }).eq('memberstack_id', row.member_id);
  }
  const removed = await purgeCritiqueStorage(sb, critiqueId);
  await sb.from('critique_shares').delete().eq('critique_id', critiqueId);
  await sb.from('critique_member_feedback').delete().eq('critique_id', critiqueId);
  await sb.from('critique_reviews').delete().eq('critique_id', critiqueId);
  await sb.from('critiques').delete().eq('id', critiqueId);
  return removed;
}

async function deleteWorkingAndCrops(sb, critiqueId) {
  const { data: images, error } = await sb
    .from('critique_images')
    .select('id, kind, bucket, storage_path, deleted_at')
    .eq('critique_id', critiqueId)
    .is('deleted_at', null);
  if (error) throw new Error(error.message);
  const doomed = (images || []).filter((i) => {
    const k = String(i.kind);
    return k === 'working' || /^crop_\d+$/.test(k);
  });
  for (const img of doomed) {
    await sb.storage.from(img.bucket).remove([img.storage_path]);
    await sb.from('critique_images').update({ deleted_at: new Date().toISOString() }).eq('id', img.id);
  }
  return doomed.length;
}

module.exports = {
  WORKING,
  THUMBS,
  EMAIL_PUBLIC,
  ensureEmailThumb,
  CROP_KINDS,
  CROP_REGIONS,
  createUploadPlan,
  downloadImage,
  signedReadUrl,
  saveCropThumbs,
  DISPLAY_LONG_EDGE,
  makeDisplayCopy,
  saveDisplayCopy,
  deleteWorkingAndCrops,
  listPrefix,
  purgeCritiqueStorage,
  deleteCritiqueAndStorage,
  pathFor,
  cropThumbKind,
  cropRegionLabel
};
