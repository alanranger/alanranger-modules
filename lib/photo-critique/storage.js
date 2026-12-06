const sharp = require('sharp');

const WORKING = 'critique-working';
const THUMBS = 'critique-thumbs';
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
 * Persist 250px long-edge JPG thumbs of each 100% crop before deleting working/crops.
 * kind = crop_thumb_N; region label is encoded in the storage path for captions.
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
      .resize({ width: 250, height: 250, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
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

/**
 * Persist a sharper hero "display" copy (1200px long edge, JPEG q82) before the
 * working file is deleted. Kept with the critique like `thumb`; kind = display.
 * Returns { bytes, kb } so callers can report storage impact.
 */
async function saveDisplayCopy(sb, critiqueId, workingBuf) {
  const storage_path = `${critiqueId}/display.jpg`;
  const buf = await sharp(workingBuf, { failOn: 'none' })
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  const { error: upErr } = await sb.storage.from(THUMBS).upload(storage_path, buf, {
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
  return { bytes: buf.length, kb: Math.round((buf.length / 1024) * 10) / 10 };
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

/** Remove every storage object under this critique id in both buckets, then image rows. */
async function purgeCritiqueStorage(sb, critiqueId) {
  if (!critiqueId) throw new Error('critiqueId required');
  const removed = [];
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
  const removed = await purgeCritiqueStorage(sb, critiqueId);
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
  CROP_KINDS,
  CROP_REGIONS,
  createUploadPlan,
  downloadImage,
  signedReadUrl,
  saveCropThumbs,
  saveDisplayCopy,
  deleteWorkingAndCrops,
  listPrefix,
  purgeCritiqueStorage,
  deleteCritiqueAndStorage,
  pathFor,
  cropThumbKind,
  cropRegionLabel
};
