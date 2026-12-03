const WORKING = 'critique-working';
const THUMBS = 'critique-thumbs';
const CROP_KINDS = Array.from({ length: 9 }, (_, i) => `crop_${i}`);

function pathFor(critiqueId, kind) {
  return `${critiqueId}/${kind}.jpg`;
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

async function deleteWorkingAndCrops(sb, critiqueId) {
  const { data: images, error } = await sb
    .from('critique_images')
    .select('id, kind, bucket, storage_path, deleted_at')
    .eq('critique_id', critiqueId)
    .is('deleted_at', null);
  if (error) throw new Error(error.message);
  const doomed = (images || []).filter((i) => i.kind === 'working' || String(i.kind).startsWith('crop_'));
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
  createUploadPlan,
  downloadImage,
  signedReadUrl,
  deleteWorkingAndCrops,
  pathFor
};
