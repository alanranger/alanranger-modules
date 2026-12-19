const crypto = require('crypto');
const sharp = require('sharp');

function sha1Hex(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[i];
}

function luminance(r, g, b) {
  return Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
}

function pct(n, total) {
  return total ? Math.round((n / total) * 10000) / 100 : 0;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

const HIGH_SAT = 0.75;
const HUE_BANDS = [
  { name: 'red', lo: 330, hi: 30 },
  { name: 'yellow', lo: 30, hi: 90 },
  { name: 'green', lo: 90, hi: 150 },
  { name: 'cyan', lo: 150, hi: 210 },
  { name: 'blue', lo: 210, hi: 270 },
  { name: 'magenta', lo: 270, hi: 330 }
];

/** HSV saturation 0–1 and hue 0–360. Grey / black → sat 0. */
function hsvSatHue(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return { h: 0, s: 0 };
  const d = max - min;
  const s = d / max;
  if (!d) return { h: 0, s: 0 };
  let h = max === r ? ((g - b) / d) % 6
    : max === g ? (b - r) / d + 2
      : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s };
}

function hueBandIndex(h) {
  if (h >= 330 || h < 30) return 0;
  if (h < 90) return 1;
  if (h < 150) return 2;
  if (h < 210) return 3;
  if (h < 270) return 4;
  return 5;
}

function satSummary(sats) {
  if (!sats.length) return { mean: 0, p95: 0, pct_high: 0 };
  const sorted = sats.slice().sort((a, b) => a - b);
  const mean = sats.reduce((sum, v) => sum + v, 0) / sats.length;
  let high = 0;
  for (const v of sats) if (v >= HIGH_SAT) high += 1;
  return {
    mean: round3(mean),
    p95: round3(percentile(sorted, 95)),
    pct_high: pct(high, sats.length)
  };
}

/** Whole-frame + 3×3 HSV saturation, plus the strongest hue bands. */
function saturationStats(data, w, h) {
  const step = Math.max(1, Math.round(Math.min(w, h) / 800));
  const all = [];
  const cells = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => []));
  const bands = HUE_BANDS.map((b) => ({ name: b.name, n: 0, satSum: 0 }));
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const { h: hue, s } = hsvSatHue(data[i], data[i + 1], data[i + 2]);
      all.push(s);
      const cx = Math.min(2, Math.floor((x / w) * 3));
      const cy = Math.min(2, Math.floor((y / h) * 3));
      cells[cy][cx].push(s);
      const bi = hueBandIndex(hue);
      bands[bi].n += 1;
      bands[bi].satSum += s;
    }
  }
  const frame = satSummary(all);
  const hue_bands = bands
    .map((b) => ({
      hue: b.name,
      share_pct: pct(b.n, all.length),
      mean_sat: b.n ? round3(b.satSum / b.n) : 0
    }))
    .filter((b) => b.share_pct >= 1)
    .sort((a, b) => b.mean_sat - a.mean_sat)
    .slice(0, 4);
  return {
    space: 'hsv',
    high_threshold: HIGH_SAT,
    mean: frame.mean,
    p95: frame.p95,
    pct_high: frame.pct_high,
    grid_3x3: cells.map((row) => row.map(satSummary)),
    hue_bands
  };
}

/** Channel clip counts for one pixel at threshold. */
function channelClipFlags(r, g, b, thr = 250) {
  const n = (r >= thr ? 1 : 0) + (g >= thr ? 1 : 0) + (b >= thr ? 1 : 0);
  return { any1: n >= 1, twoPlus: n >= 2, all3: n >= 3 };
}

/**
 * 8×6 grid + frame totals for all3 / two+ / any1 channel clipping.
 * Keeps legacy `clipped` = all3 for older readers.
 */
function gridClipExtended(data, w, h, cols, rows, thr = 250) {
  const cellW = Math.max(1, Math.floor(w / cols));
  const cellH = Math.max(1, Math.floor(h / rows));
  const grid = [];
  const totals = { all3: 0, two_plus: 0, any1: 0, pixels: 0 };

  for (let ry = 0; ry < rows; ry += 1) {
    const row = [];
    for (let cx = 0; cx < cols; cx += 1) {
      let all3 = 0;
      let twoPlus = 0;
      let any1 = 0;
      let total = 0;
      const x0 = cx * cellW;
      const y0 = ry * cellH;
      const x1 = cx === cols - 1 ? w : x0 + cellW;
      const y1 = ry === rows - 1 ? h : y0 + cellH;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * w + x) * 4;
          total += 1;
          const f = channelClipFlags(data[i], data[i + 1], data[i + 2], thr);
          if (f.any1) any1 += 1;
          if (f.twoPlus) twoPlus += 1;
          if (f.all3) all3 += 1;
        }
      }
      totals.all3 += all3;
      totals.two_plus += twoPlus;
      totals.any1 += any1;
      totals.pixels += total;
      row.push({
        clipped: all3,
        all3,
        two_plus: twoPlus,
        any1,
        total,
        pct: pct(all3, total),
        pct_all3: pct(all3, total),
        pct_two_plus: pct(twoPlus, total),
        pct_any1: pct(any1, total)
      });
    }
    grid.push(row);
  }

  return {
    grid,
    totals: {
      ...totals,
      pct_all3: pct(totals.all3, totals.pixels),
      pct_two_plus: pct(totals.two_plus, totals.pixels),
      pct_any1: pct(totals.any1, totals.pixels)
    }
  };
}

/** Legacy shape: array of rows (all3 as clipped). */
function gridClip(data, w, h, cols, rows) {
  return gridClipExtended(data, w, h, cols, rows).grid;
}

/**
 * Detail-less bright pixels: luma >= max(p99.5, 220) and low 5×5 local stdev.
 * Returns count, share, and 8×6 cells that cluster them.
 */
function detailLessHighlights(data, w, h, p995, opts = {}) {
  // JPEG softens micro-texture: allow slightly higher local stdev than a raw file.
  const lumaFloor = Math.max(Number(p995) || 0, opts.minLuma ?? 220);
  const maxStdev = opts.maxStdev ?? 6;
  const cols = 8;
  const rows = 6;
  const cellW = Math.max(1, Math.floor(w / cols));
  const cellH = Math.max(1, Math.floor(h / rows));
  const cellCounts = Array.from({ length: rows }, () => Array(cols).fill(0));
  let count = 0;
  const pixels = w * h;

  function lumaAt(x, y) {
    const i = (y * w + x) * 4;
    return luminance(data[i], data[i + 1], data[i + 2]);
  }

  function localStdev(x, y) {
    let sum = 0;
    let sumSq = 0;
    let n = 0;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const xx = Math.min(w - 1, Math.max(0, x + dx));
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        const L = lumaAt(xx, yy);
        sum += L;
        sumSq += L * L;
        n += 1;
      }
    }
    const mean = sum / n;
    return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  }

  // subsample every 2nd pixel for speed on large frames; scale count
  const step = Math.max(1, Math.round(Math.min(w, h) / 800));
  let sampled = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      sampled += 1;
      const L = lumaAt(x, y);
      if (L < lumaFloor) continue;
      if (localStdev(x, y) > maxStdev) continue;
      count += 1;
      const cx = Math.min(cols - 1, Math.floor(x / cellW));
      const ry = Math.min(rows - 1, Math.floor(y / cellH));
      cellCounts[ry][cx] += 1;
    }
  }

  const scale = pixels / Math.max(1, sampled);
  const estCount = Math.round(count * scale);
  const hotCells = [];
  for (let ry = 0; ry < rows; ry += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      const c = Math.round(cellCounts[ry][cx] * scale);
      if (c > 0) hotCells.push({ row: ry, col: cx, count: c });
    }
  }
  hotCells.sort((a, b) => b.count - a.count);

  return {
    count: estCount,
    pct_of_frame: pct(estCount, pixels),
    luma_floor: lumaFloor,
    max_stdev: maxStdev,
    sample_step: step,
    hot_cells: hotCells.slice(0, 12)
  };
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

  const clip = gridClipExtended(data, w, h, 8, 6);
  const detailLess = detailLessHighlights(data, w, h, percentiles.p99_5);
  const rgbGrid = gridRgb(data, w, h, 4, 4);

  const clearAll3 = clip.totals.all3 === 0;
  const clearTwo = clip.totals.two_plus === 0;
  const clearAny = clip.totals.any1 === 0;
  const clearDetail = detailLess.pct_of_frame < 0.15;
  const highlights_clear = clearAll3 && clearTwo && clearAny && clearDetail;

  return {
    width: meta.width || w,
    height: meta.height || h,
    format: meta.format || 'jpeg',
    luminance_percentiles: percentiles,
    clipping_grid_8x6: clip.grid,
    clipping: {
      threshold: 250,
      all3: clip.totals.all3,
      two_plus: clip.totals.two_plus,
      any1: clip.totals.any1,
      pct_all3: clip.totals.pct_all3,
      pct_two_plus: clip.totals.pct_two_plus,
      pct_any1: clip.totals.pct_any1,
      pixels: clip.totals.pixels
    },
    detail_less_highlights: detailLess,
    highlights_clear,
    rgb_means_4x4: rgbGrid,
    saturation: saturationStats(data, w, h)
  };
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

async function persistWorkingMeasures(sb, critiqueId, workingBuf, measurements) {
  const { error } = await sb.from('critiques').update({
    measurements,
    working_jpeg_sha1: sha1Hex(workingBuf)
  }).eq('id', critiqueId);
  if (error) throw new Error(error.message);
}

module.exports = {
  sha1Hex,
  persistWorkingMeasures,
  measureBuffer,
  downscaleLongEdge,
  gridClip,
  gridClipExtended,
  detailLessHighlights,
  channelClipFlags,
  hsvSatHue,
  saturationStats,
  HIGH_SAT
};
