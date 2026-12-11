import { useEffect, useRef, useState } from 'react';
import {
  beginDrag,
  applyDrag,
  applyPatch,
  paintCircles,
  pointFromEvent,
  circGlyph,
  removeShape,
  maxLetterIndex
} from '../../lib/photo-critique/circle-edit';

function isTyping(el) {
  if (!el || !el.closest) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return !!el.closest('textarea, input, select, [contenteditable="true"]');
}

function labelForKind(idKind, shape) {
  return idKind === 'letter' ? String(shape.n) : circGlyph(shape.n);
}

export default function CircleCanvas({
  photo,
  overlay = false,
  shapes,
  setShapes,
  overlayShapes = [],
  selected,
  onSelect,
  idKind = 'number',
  readOnly = false,
  allowDraw = true,
  title,
  testId
}) {
  const canvasRef = useRef(null);
  const imgRef = useRef(null);
  const drag = useRef(null);
  const seq = useRef(maxLetterIndex(shapes));
  const [preview, setPreview] = useState(null);
  const color = idKind === 'letter' ? '#93c5fd' : '#E57200';
  const dashed = idKind === 'letter';

  function peekNext() {
    if (idKind === 'letter') return String.fromCharCode(65 + seq.current);
    return shapes.length + 1;
  }

  function takeNext() {
    if (idKind === 'letter') {
      const n = String.fromCharCode(65 + seq.current);
      seq.current += 1;
      return n;
    }
    return shapes.length + 1;
  }

  function redraw(extra) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (overlay) {
      canvas.width = Math.max(1, Math.round(canvas.offsetWidth || canvas.getBoundingClientRect().width));
      canvas.height = Math.max(1, Math.round(canvas.offsetHeight || canvas.getBoundingClientRect().height));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    } else {
      const img = imgRef.current;
      if (!img) return;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
    }
    paintCircles(ctx, canvas, {
      shapes,
      overlayShapes,
      preview: extra || preview,
      selected,
      color,
      dashed,
      labelFor: (s) => labelForKind(idKind, s)
    });
  }

  useEffect(() => {
    const max = maxLetterIndex(shapes);
    if (max > seq.current) seq.current = max;
  }, [shapes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    if (!overlay) {
      if (!photo) return undefined;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imgRef.current = img;
        redraw(preview);
      };
      img.src = photo;
      return () => { img.onload = null; };
    }
    const host = canvas.parentElement;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => redraw(preview)) : null;
    if (host && ro) ro.observe(host);
    redraw(preview);
    return () => { if (ro) ro.disconnect(); };
  }, [photo, overlay, shapes, preview, selected, overlayShapes, idKind]);

  useEffect(() => {
    if (readOnly) return undefined;
    function onKey(e) {
      if (isTyping(e.target)) return;
      if (e.key === 'Escape') onSelect(null);
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected != null) {
        e.preventDefault();
        setShapes((list) => removeShape(list, selected, idKind));
        onSelect(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOnly, selected, setShapes, onSelect, idKind]);

  function onDown(e) {
    if (readOnly) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const p = pointFromEvent(canvas, e);
    const d = beginDrag(p, shapes, selected, allowDraw);
    if (d.select !== undefined) onSelect(d.select);
    if (d.mode === 'draw') d.preview = drawPreviewSafe(d, p);
    drag.current = d;
    if (d.preview) setPreview(d.preview);
    try { canvas.setPointerCapture(e.pointerId); } catch (_e) { /* ignore */ }
  }

  function drawPreviewSafe(d, p) {
    const frame = applyDrag(d, p, peekNext());
    return frame.preview || null;
  }

  function onMove(e) {
    if (readOnly || !drag.current) return;
    e.preventDefault();
    const p = pointFromEvent(canvasRef.current, e);
    const frame = applyDrag(drag.current, p, peekNext());
    if (frame.preview) {
      drag.current.preview = frame.preview;
      setPreview(frame.preview);
    }
    if (frame.patch) setShapes((list) => applyPatch(list, frame.patch));
  }

  function onUp() {
    const d = drag.current;
    const shape = d?.preview || preview;
    if (d?.mode === 'draw' && shape) {
      const n = takeNext();
      setShapes((a) => [...a, { ...shape, n }]);
      onSelect(n);
    }
    drag.current = null;
    setPreview(null);
  }

  if (!overlay && !photo) {
    return <div style={{ aspectRatio: '3/2', background: '#1f2937', borderRadius: 8 }} />;
  }

  const drawing = overlay && allowDraw && !readOnly;
  const style = overlay
    ? {
      position: 'absolute', inset: 0, width: '100%', height: '100%',
      zIndex: drawing ? 10 : 1,
      cursor: readOnly ? 'default' : 'crosshair', touchAction: 'none',
      pointerEvents: readOnly ? 'none' : 'auto', background: 'transparent'
    }
    : {
      width: '100%', height: 'auto', display: 'block', borderRadius: 8,
      cursor: 'crosshair', touchAction: 'none', background: 'transparent'
    };
  const sel = shapes.find((s) => s.n === selected);

  return (
    <>
      <canvas
        ref={canvasRef}
        title={title}
        data-testid={testId}
        data-rx={sel ? String(sel.rx) : ''}
        data-ry={sel ? String(sel.ry) : ''}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={style}
      />
      {overlay
        ? shapes.map((s) => (
          <span
            key={s.n}
            data-testid={`mf-photo-circ-${s.n}`}
            style={{
              position: 'absolute',
              left: `${s.x * 100}%`,
              top: `${s.y * 100}%`,
              width: 8,
              height: 8,
              transform: 'translate(-50%,-50%)',
              pointerEvents: 'none',
              zIndex: 2
            }}
          />
        ))
        : null}
    </>
  );
}
