const sharp = require('sharp');

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[i];
}

function luminance(r, g, b) {
  return Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
}

async function measureBuffer(buf) {
  const img = sharp(buf, { failOn: 'none' });
  const meta = await img.metadata();
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const lumas = [];
  for (let i = 0; i < data.length; i += 4) {
    lumas.push(luminance(data[i], data[i + 1], data[i + 2]));
  }
  lumas.sort((a, b) => a - b);
  const percentiles = {
    p0_5: percentile(lumas, 0.5),
    p5: percentile(lumas, 5),
    p50: percentile(lumas, 50),
    p95: percentile(lumas, 95),
    p99_5: percentile(lumas, 99.5)
  };

  const clipGrid = gridClip(data, w, h, 8, 6);
  const rgbGrid = gridRgb(data, w, h, 4, 4);
  return {
    width: meta.width || w,
    height: meta.height || h,
    format: meta.format || 'jpeg',
    luminance_percentiles: percentiles,
    clipping_grid_8x6: clipGrid,
    rgb_means_4x4: rgbGrid
  };
}

function gridClip(data, w, h, cols, rows) {
  const cellW = Math.max(1, Math.floor(w / cols));
  const cellH = Math.max(1, Math.floor(h / rows));
  const out = [];
  for (let ry = 0; ry < rows; ry += 1) {
    const row = [];
    for (let cx = 0; cx < cols; cx += 1) {
      let clipped = 0;
      let total = 0;
      const x0 = cx * cellW;
      const y0 = ry * cellH;
      const x1 = cx === cols - 1 ? w : x0 + cellW;
      const y1 = ry === rows - 1 ? h : y0 + cellH;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * w + x) * 4;
          total += 1;
          if (data[i] >= 250 && data[i + 1] >= 250 && data[i + 2] >= 250) clipped += 1;
        }
      }
      row.push({ clipped, total, pct: total ? Math.round((clipped / total) * 10000) / 100 : 0 });
    }
    out.push(row);
  }
  return out;
}

function gridRgb(data, w, h, cols, rows) {
  const cellW = Math.max(1, Math.floor(w / cols));
  const cellH = Math.max(1, Math.floor(h / rows));
  const out = [];
  for (let ry = 0; ry < rows; ry += 1) {
    const row = [];
    for (let cx = 0; cx < cols; cx += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      const x0 = cx * cellW;
      const y0 = ry * cellH;
      const x1 = cx === cols - 1 ? w : x0 + cellW;
      const y1 = ry === rows - 1 ? h : y0 + cellH;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * w + x) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n += 1;
        }
      }
      row.push({
        r: n ? Math.round(r / n) : 0,
        g: n ? Math.round(g / n) : 0,
        b: n ? Math.round(b / n) : 0
      });
    }
    out.push(row);
  }
  return out;
}

async function downscaleLongEdge(buf, longEdge = 2576) {
  const img = sharp(buf, { failOn: 'none' });
  const meta = await img.metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  const long = Math.max(w, h);
  if (!long || long <= longEdge) return img.jpeg({ quality: 90 }).toBuffer();
  const scale = longEdge / long;
  return img
    .resize(Math.round(w * scale), Math.round(h * scale), { fit: 'inside' })
    .jpeg({ quality: 90 })
    .toBuffer();
}

module.exports = { measureBuffer, downscaleLongEdge };
