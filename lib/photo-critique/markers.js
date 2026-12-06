/**
 * Marker positions for photo critique: clamp where, one marker per point, nudge overlaps.
 * where = { x, y } as % of frame (0–100) from top-left centre of the named element.
 */

const NUDGE_PCT = 3;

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

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Nudge display positions so centres stay ≥ NUDGE_PCT apart. Stored where is untouched. */
function nudgeApart(points) {
  const out = points.map((p) => ({ ...p, x: p.x, y: p.y }));
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (let i = 0; i < out.length; i += 1) {
      for (let j = i + 1; j < out.length; j += 1) {
        const a = out[i];
        const b = out[j];
        const d = dist(a, b);
        if (d >= NUDGE_PCT || d === 0) {
          if (d === 0) {
            b.x = Math.min(100, b.x + NUDGE_PCT);
            moved = true;
          }
          continue;
        }
        const need = (NUDGE_PCT - d) / 2;
        const ux = (b.x - a.x) / d;
        const uy = (b.y - a.y) / d;
        a.x = Math.min(100, Math.max(0, a.x - ux * need));
        a.y = Math.min(100, Math.max(0, a.y - uy * need));
        b.x = Math.min(100, Math.max(0, b.x + ux * need));
        b.y = Math.min(100, Math.max(0, b.y + uy * need));
        moved = true;
      }
    }
    if (!moved) break;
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
  if (step4 && clampWhere(step4.where)) {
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

  const nudged = nudgeApart(raw);
  const markers = [];
  let num = 1;
  for (const g of nudged) {
    const id = num;
    num += 1;
    markers.push({
      id,
      kind: g.kind,
      glyph: g.kind === 'main' ? '!' : String(id),
      x: g.x,
      y: g.y,
      src: g.src,
      text: g.text,
      keys: [g.key],
      markKind: g.markKind,
      markIndex: g.markIndex,
      tipClass: tipFlipClass(g.x, g.y)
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

module.exports = {
  clampWhere,
  sanitizeCritiqueWhere,
  buildMarkers,
  NUDGE_PCT
};
