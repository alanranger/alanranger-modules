/** Helpers for admin critique review circles (fraction coords) and drafting. */

const sharp = require('sharp');
const { downloadImage, signedReadUrl, THUMBS } = require('./storage');

function circLabelLines(annotations) {
  return (annotations || [])
    .filter((a) => a && (a.label || '').trim())
    .map((a) => `${circNum(a.n)} ${String(a.label).trim()}`);
}

function circNum(n) {
  const map = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
  const i = Number(n) - 1;
  return map[i] || `(${n})`;
}

function wrongFindingLines(marks) {
  return (marks || [])
    .filter((m) => m && m.mark === 'wrong')
    .map((m) => {
      const base = `False claim (${m.kind}${m.index != null ? ` #${m.index + 1}` : ''}): ${m.text || ''}`.trim();
      const fix = (m.note || m.correction || '').trim();
      return fix ? `${base} — actually: ${fix}` : base;
    });
}

async function loadDisplayBuffer(sb, critiqueId) {
  const { data: img } = await sb
    .from('critique_images')
    .select('bucket, storage_path, deleted_at, kind')
    .eq('critique_id', critiqueId)
    .eq('kind', 'display')
    .maybeSingle();
  if (img && !img.deleted_at) {
    return downloadImage(sb, img.bucket || THUMBS, img.storage_path);
  }
  const { data: thumb } = await sb
    .from('critique_images')
    .select('bucket, storage_path, deleted_at')
    .eq('critique_id', critiqueId)
    .eq('kind', 'thumb')
    .maybeSingle();
  if (thumb && !thumb.deleted_at) {
    return downloadImage(sb, thumb.bucket || THUMBS, thumb.storage_path);
  }
  return null;
}

/** Crop one annotation from display buffer; pad ~20%; max long edge 512. */
async function cropAnnotationJpeg(displayBuf, ann) {
  const meta = await sharp(displayBuf, { failOn: 'none' }).metadata();
  const w = meta.width || 1;
  const h = meta.height || 1;
  const cx = Number(ann.x) * w;
  const cy = Number(ann.y) * h;
  const rx = Math.max(4, Number(ann.rx) * w);
  const ry = Math.max(4, Number(ann.ry) * h);
  const padX = rx * 0.2;
  const padY = ry * 0.2;
  let left = Math.floor(cx - rx - padX);
  let top = Math.floor(cy - ry - padY);
  let width = Math.ceil((rx + padX) * 2);
  let height = Math.ceil((ry + padY) * 2);
  left = Math.max(0, Math.min(left, w - 1));
  top = Math.max(0, Math.min(top, h - 1));
  width = Math.max(1, Math.min(width, w - left));
  height = Math.max(1, Math.min(height, h - top));
  return sharp(displayBuf, { failOn: 'none' })
    .extract({ left, top, width, height })
    .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
}

module.exports = {
  circLabelLines,
  circNum,
  wrongFindingLines,
  loadDisplayBuffer,
  cropAnnotationJpeg,
  signedReadUrl
};
