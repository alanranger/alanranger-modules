/** Shared circle geometry, paint, and drag math for admin + member editors. */

const CIRC_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function clamp01(n) {
  return Math.min(1, Math.max(0, n));
}

function circGlyph(n) {
  return CIRC_NUMS[Number(n) - 1] || `(${n})`;
}

function circLetter(i) {
  return LETTERS[i] || LETTERS[LETTERS.length - 1];
}

function normalizeAnnotations(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter((a) => a && Number(a.x) <= 1 && Number(a.y) <= 1)
    .map((a, i) => ({
      n: Number(a.n) || i + 1,
      x: Number(a.x) || 0.5,
      y: Number(a.y) || 0.5,
      rx: Math.max(0.01, Number(a.rx) || Number(a.r) || 0.03),
      ry: Math.max(0.01, Number(a.ry) || Number(a.r) || 0.03),
      label: a.label || ''
    }));
}

function hitCircle(p, a) {
  const dx = (p.x - a.x) / Math.max(0.01, a.rx);
  const dy = (p.y - a.y) / Math.max(0.01, a.ry);
  return (dx * dx + dy * dy) <= 1;
}

function hitHandle(p, a) {
  const hs = 0.018;
  const pts = [
    { k: 'n', x: a.x, y: a.y - a.ry },
    { k: 'e', x: a.x + a.rx, y: a.y },
    { k: 's', x: a.x, y: a.y + a.ry },
    { k: 'w', x: a.x - a.rx, y: a.y }
  ];
  for (const h of pts) {
    if (Math.abs(p.x - h.x) <= hs && Math.abs(p.y - h.y) <= hs) return h.k;
  }
  return null;
}

function outlineTopLeft(shape) {
  return {
    x: shape.x - shape.rx * Math.SQRT1_2,
    y: shape.y - shape.ry * Math.SQRT1_2
  };
}

function drawLabelBadge(ctx, canvas, shape, color, label) {
  const p = outlineTopLeft(shape);
  const x = p.x * canvas.width;
  const y = p.y * canvas.height;
  const r = Math.max(9, Math.round(canvas.width * 0.016));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = `700 ${Math.max(11, Math.round(r * 1.1))}px Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(label), x, y);
}

function strokeEllipse(ctx, canvas, shape, color, label, dashed) {
  const cx = shape.x * canvas.width;
  const cy = shape.y * canvas.height;
  const rx = shape.rx * canvas.width;
  const ry = shape.ry * canvas.height;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, canvas.width * 0.004);
  ctx.setLineDash(dashed ? [8, 6] : []);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  drawLabelBadge(ctx, canvas, shape, color, label);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

function drawHandles(ctx, canvas, shape, color) {
  const hs = Math.max(6, canvas.width * 0.01);
  const cx = shape.x * canvas.width;
  const cy = shape.y * canvas.height;
  const rx = shape.rx * canvas.width;
  const ry = shape.ry * canvas.height;
  for (const [hx, hy] of [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]]) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
    ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
  }
}

function paintCircles(ctx, canvas, opts) {
  const {
    shapes, overlayShapes, preview, selected, color, dashed, labelFor
  } = opts;
  for (const shape of overlayShapes || []) {
    strokeEllipse(ctx, canvas, shape, '#93c5fd', String(shape.n), true);
  }
  const list = preview ? [...shapes, preview] : shapes;
  for (const shape of list) {
    const isSel = selected === shape.n;
    strokeEllipse(ctx, canvas, shape, color, labelFor(shape), dashed || isSel);
    if (isSel) drawHandles(ctx, canvas, shape, color);
  }
}

function pointFromEvent(el, e) {
  const rect = el.getBoundingClientRect();
  const clientX = e.clientX ?? e.touches?.[0]?.clientX;
  const clientY = e.clientY ?? e.touches?.[0]?.clientY;
  return {
    x: (clientX - rect.left) / (rect.width || 1),
    y: (clientY - rect.top) / (rect.height || 1)
  };
}

function drawPreview(x0, y0, p, n) {
  const rx = Math.max(0.01, Math.abs(p.x - x0));
  const ry = Math.max(0.01, Math.abs(p.y - y0));
  const tiny = rx < 0.008 && ry < 0.008;
  return {
    n, x: x0, y: y0,
    rx: tiny ? 0.03 : rx, ry: tiny ? 0.03 : ry, label: ''
  };
}

function resizedShape(start, handle, p) {
  let rx = start.rx;
  let ry = start.ry;
  if (handle === 'e' || handle === 'w') rx = Math.max(0.01, Math.abs(p.x - start.x));
  if (handle === 'n' || handle === 's') ry = Math.max(0.01, Math.abs(p.y - start.y));
  return { rx, ry };
}

function beginDrag(p, shapes, selectedN, allowDraw) {
  const sel = selectedN != null ? shapes.find((a) => a.n === selectedN) : null;
  if (sel) {
    const handle = hitHandle(p, sel);
    if (handle) return { mode: 'resize', n: sel.n, handle, start: { ...sel } };
    if (hitCircle(p, sel)) return { mode: 'move', n: sel.n, ox: p.x - sel.x, oy: p.y - sel.y };
  }
  for (let i = shapes.length - 1; i >= 0; i -= 1) {
    const a = shapes[i];
    if (!hitHandle(p, a) && !hitCircle(p, a)) continue;
    const handle = hitHandle(p, a);
    if (handle) return { mode: 'resize', n: a.n, handle, start: { ...a }, select: a.n };
    return { mode: 'move', n: a.n, ox: p.x - a.x, oy: p.y - a.y, select: a.n };
  }
  if (!allowDraw) return { mode: 'none', select: null };
  return { mode: 'draw', x0: p.x, y0: p.y, select: null };
}

function applyDrag(d, p, nextN) {
  if (!d || d.mode === 'none') return {};
  if (d.mode === 'draw') return { preview: drawPreview(d.x0, d.y0, p, nextN) };
  if (d.mode === 'move') {
    return { patch: { n: d.n, x: clamp01(p.x - d.ox), y: clamp01(p.y - d.oy) } };
  }
  if (d.mode === 'resize') return { patch: { n: d.n, ...resizedShape(d.start, d.handle, p) } };
  return {};
}

function applyPatch(list, patch) {
  if (!patch) return list;
  return list.map((a) => (a.n === patch.n ? { ...a, ...patch } : a));
}

function removeShape(list, n, idKind) {
  const next = list.filter((x) => x.n !== n);
  if (idKind === 'number') return next.map((x, i) => ({ ...x, n: i + 1 }));
  return next;
}

function maxLetterIndex(list) {
  let max = 0;
  for (const s of list || []) {
    const code = String(s.n || '').toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) max = Math.max(max, code - 64);
  }
  return max;
}

function nextFreeLetter(used) {
  for (let i = 0; i < 26; i += 1) {
    const n = circLetter(i);
    if (!used.has(n)) return n;
  }
  return 'Z';
}

function circleLetter(rawN, used) {
  const n = String(rawN || '').toUpperCase();
  if (n.length === 1 && n >= 'A' && n <= 'Z' && !used.has(n)) return n;
  return nextFreeLetter(used);
}

module.exports = {
  CIRC_NUMS,
  clamp01,
  circGlyph,
  circLetter,
  outlineTopLeft,
  normalizeAnnotations,
  hitCircle,
  hitHandle,
  strokeEllipse,
  drawHandles,
  paintCircles,
  pointFromEvent,
  drawPreview,
  resizedShape,
  beginDrag,
  applyDrag,
  applyPatch,
  removeShape,
  maxLetterIndex,
  nextFreeLetter,
  circleLetter
};
