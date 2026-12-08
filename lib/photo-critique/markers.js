/**
 * Marker positions for photo critique: clamp where, one marker per point,
 * fan same-spot clusters with screen-pixel offsets (leader lines drawn in UI).
 * where = { x, y } as % of frame (0–100) from top-left centre of the named element.
 */

const NUDGE_PCT = 3;
const FAN_PX = 28;
const CLUSTER_PCT = 0.5;

function clampWhere(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.min(100, Math.max(0, x)),
    y: Math.min(100, Math.max(0, y))
  };
}

/** Drop invalid where on step2 points, step4, technique_lines — never fail a critique. */
function sanitizeCritiqueWhere(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  if (out.step2 && Array.isArray(out.step2.points)) {
    out.step2 = {
      ...out.step2,
      points: out.step2.points.map((p) => {
        if (!p || typeof p !== 'object') return p;
        const where = clampWhere(p.where);
        if (!where) {
          const { where: _drop, ...rest } = p;
          return rest;
        }
        return { ...p, where };
      })
    };
  }
  if (out.step4 && typeof out.step4 === 'object') {
    const where = clampWhere(out.step4.where);
    if (!where) {
      const { where: _drop, ...rest } = out.step4;
      out.step4 = rest;
    } else {
      out.step4 = { ...out.step4, where };
    }
  }
  if (Array.isArray(out.technique_lines)) {
    out.technique_lines = out.technique_lines.map((l) => {
      if (!l || typeof l !== 'object') return l;
      const where = clampWhere(l.where);
      if (!where) {
        const { where: _drop, ...rest } = l;
        return rest;
      }
      return { ...l, where };
    });
  }
  return out;
}

function clusterKey(x, y) {
  const q = (v) => Math.round(v / CLUSTER_PCT) * CLUSTER_PCT;
  return `${q(x)},${q(y)}`;
}

function clampOffset(ox, oy, dx, dy) {
  let x = dx;
  let y = dy;
  if (ox <= 2 && x < 0) x = Math.abs(x);
  if (ox >= 98 && x > 0) x = -Math.abs(x);
  if (oy <= 2 && y < 0) y = Math.abs(y);
  if (oy >= 98 && y > 0) y = -Math.abs(y);
  return { dx: x, dy: y };
}

/**
 * Same-spot clusters fan out at FAN_PX; single markers stay on their where.
 * Stores ox/oy (true) and dx/dy (screen px). Never moves the true where.
 */
function fanApart(points) {
  const groups = new Map();
  for (const p of points) {
    const k = clusterKey(p.x, p.y);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const out = [];
  for (const list of groups.values()) {
    const ox = list.reduce((s, p) => s + p.x, 0) / list.length;
    const oy = list.reduce((s, p) => s + p.y, 0) / list.length;
    const n = list.length;
    list.forEach((p, i) => {
      let dx = 0;
      let dy = 0;
      if (n > 1) {
        const a = ((Math.PI * 2) * i) / n - Math.PI / 2;
        dx = Math.cos(a) * FAN_PX;
        dy = Math.sin(a) * FAN_PX;
      }
      const clamped = clampOffset(ox, oy, dx, dy);
      out.push({ ...p, ox, oy, x: ox, y: oy, dx: clamped.dx, dy: clamped.dy });
    });
  }
  return out;
}

/**
 * Build markers for ! points + main issue — one marker each, no merge.
 * Returns { markers, byKey } where byKey maps "step2:3" → marker id for clickable labels.
 */
function buildMarkers(critique) {
  const c = critique || {};
  const raw = [];
  const step4 = c.step4;
  if (step4 && !step4.no_main_issue && clampWhere(step4.where)) {
    raw.push({
      key: 'step4:0',
      markKind: 'diagnosis',
      markIndex: 0,
      kind: 'main',
      x: step4.where.x,
      y: step4.where.y,
      src: 'Step 4 · Main issue',
      label: 'Main issue',
      text: String(step4.headline || step4.body || '').trim()
    });
  }
  (c.step2?.points || []).forEach((p, i) => {
    if (!p || p.status !== 'warn') return;
    const where = clampWhere(p.where);
    if (!where) return;
    raw.push({
      key: `step2:${i}`,
      markKind: 'step2',
      markIndex: i,
      kind: 'warn',
      x: where.x,
      y: where.y,
      src: `Step 2 · ${p.label || 'Point'}`,
      label: p.label || 'Point',
      text: String(p.text || '').trim()
    });
  });
  (c.technique_lines || []).forEach((l, i) => {
    if (!l || l.status !== 'warn') return;
    const where = clampWhere(l.where);
    if (!where) return;
    raw.push({
      key: `technique:${i}`,
      markKind: 'technique',
      markIndex: i,
      kind: 'warn',
      x: where.x,
      y: where.y,
      src: 'Technique',
      label: 'Technique',
      text: String(l.text || '').trim()
    });
  });

  if (!raw.length) return { markers: [], byKey: {} };

  const placed = fanApart(raw);
  const markers = [];
  let num = 1;
  for (const g of placed) {
    const id = num;
    num += 1;
    const tipX = g.ox + (g.dx === 0 ? 0 : (g.dx > 0 ? 8 : -8));
    const tipY = g.oy + (g.dy === 0 ? 0 : (g.dy > 0 ? 8 : -8));
    markers.push({
      id,
      kind: g.kind,
      glyph: g.kind === 'main' ? '!' : String(id),
      x: g.ox,
      y: g.oy,
      ox: g.ox,
      oy: g.oy,
      dx: g.dx || 0,
      dy: g.dy || 0,
      src: g.src,
      text: g.text,
      keys: [g.key],
      markKind: g.markKind,
      markIndex: g.markIndex,
      tipClass: tipFlipClass(tipX, tipY)
    });
  }

  const byKey = {};
  for (const m of markers) {
    for (const k of m.keys) byKey[k] = m.id;
  }
  return { markers, byKey };
}

function tipFlipClass(x, y) {
  const parts = [];
  if (x > 72) parts.push('r');
  else if (x < 28) parts.push('l');
  if (y < 22) parts.push('b');
  return parts.join(' ');
}

function markerKeyForRow(row) {
  if (!row) return null;
  if (row.kind === 'diagnosis') return 'step4:0';
  if (row.kind === 'step2') return `step2:${row.index}`;
  if (row.kind === 'technique') return `technique:${row.index}`;
  return null;
}

module.exports = {
  clampWhere,
  sanitizeCritiqueWhere,
  buildMarkers,
  markerKeyForRow,
  NUDGE_PCT,
  FAN_PX
};
