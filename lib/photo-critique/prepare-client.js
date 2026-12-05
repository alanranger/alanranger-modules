/** Browser-only JPG preparation. Original never leaves the device except as derived JPEG blobs. */

export function assertJpeg(file) {
  const name = String(file?.name || '').toLowerCase();
  const type = String(file?.type || '').toLowerCase();
  const ok = type === 'image/jpeg' || type === 'image/jpg' || name.endsWith('.jpg') || name.endsWith('.jpeg');
  if (!ok) throw new Error('JPG only. TIFF and other formats are not accepted.');
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, quality = 0.9) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('JPEG encode failed'))), 'image/jpeg', quality);
  });
}

function drawContain(img, maxLong) {
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = long > maxLong ? maxLong / long : 1;
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

function cropSquare(img, sx, sy, size = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const sw = Math.min(size, img.naturalWidth - sx);
  const sh = Math.min(size, img.naturalHeight - sy);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return canvas;
}

function cropOrigins(w, h, size = 1024) {
  const maxX = Math.max(0, w - size);
  const maxY = Math.max(0, h - size);
  const midX = Math.floor(maxX / 2);
  const midY = Math.floor(maxY / 2);
  return [
    [0, 0], [midX, 0], [maxX, 0],
    [0, midY], [midX, midY], [maxX, midY],
    [0, maxY], [midX, maxY], [maxX, maxY]
  ];
}

/** 1024 on large files; on small files a true third of the short edge (100% pixels). */
export function detailCropSize(w, h) {
  const short = Math.min(Number(w) || 1, Number(h) || 1);
  return Math.max(1, Math.min(1024, Math.floor(short / 3)));
}

/** @returns {Promise<{working: Blob, thumb: Blob, crops: Blob[], width: number, height: number, crop_px: number, small_file: boolean}>} */
export async function prepareJpeg(file, onProgress) {
  assertJpeg(file);
  onProgress?.('preparing', 5);
  const img = await loadImage(file);
  onProgress?.('preparing', 20);
  const workingCanvas = drawContain(img, 4000);
  const working = await canvasToBlob(workingCanvas, 0.9);
  onProgress?.('preparing', 45);
  const thumbCanvas = drawContain(img, 400);
  const thumb = await canvasToBlob(thumbCanvas, 0.85);
  onProgress?.('preparing', 60);
  const cropPx = detailCropSize(img.naturalWidth, img.naturalHeight);
  const origins = cropOrigins(img.naturalWidth, img.naturalHeight, cropPx);
  const crops = [];
  for (let i = 0; i < origins.length; i += 1) {
    const [x, y] = origins[i];
    crops.push(await canvasToBlob(cropSquare(img, x, y, cropPx), 0.92));
    onProgress?.('preparing', 60 + Math.round(((i + 1) / origins.length) * 35));
  }
  onProgress?.('preparing', 100);
  return {
    working,
    thumb,
    crops,
    width: img.naturalWidth,
    height: img.naturalHeight,
    crop_px: cropPx,
    small_file: cropPx < 256
  };
}

export async function putSigned(url, blob, token) {
  // Supabase signed upload: PUT to signedUrl with the token header when provided.
  const headers = { 'Content-Type': 'image/jpeg' };
  if (token) headers['x-upsert'] = 'true';
  const res = await fetch(url, { method: 'PUT', headers, body: blob });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}
