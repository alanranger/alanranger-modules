/**
 * Photo zoom lightbox + markers (port of Photo-Critique-Photo-Markers-and-Zoom-TARGET-v1).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildMarkers } from '../../lib/photo-critique/markers';
import { ADMIN_TIPS } from '../../lib/photo-critique/critique-ui';
import { ellipseFromDrag, fracPoint } from '../../lib/photo-critique/member-feedback';
import CircleCanvas from './CircleCanvas';
import PointMarkActions from './PointMarkActions';

const zoomFeedbackListeners = new Set();
let zoomFeedbackSlot = null;

export function setZoomFeedbackSlot(next) {
  zoomFeedbackSlot = next || null;
  zoomFeedbackListeners.forEach((fn) => fn(zoomFeedbackSlot));
}

function useZoomFeedbackSlot() {
  const [slot, setSlot] = useState(zoomFeedbackSlot);
  useEffect(() => {
    zoomFeedbackListeners.add(setSlot);
    setSlot(zoomFeedbackSlot);
    return () => { zoomFeedbackListeners.delete(setSlot); };
  }, []);
  return slot;
}

const OR = '#E57200';
const WARN = '#facc15';
const MAIN = '#f87171';
const FONT = 'Arial, Helvetica, sans-serif';

const css = `
.ar-pz-fig{position:relative;border-radius:10px;overflow:visible;cursor:zoom-in}
.ar-pz-fig img{display:block;width:100%;border-radius:10px}
.ar-pz-mk{position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:2px solid #0b0f14;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:#0b0f14;cursor:pointer;box-shadow:0 0 0 2px rgba(255,255,255,.85);font-family:${FONT};z-index:2;transition:opacity .15s,width .15s,height .15s,box-shadow .15s}
.ar-pz-mk.warn{background:${WARN}}.ar-pz-mk.main{background:${MAIN}}
.ar-pz-mk .ar-pz-tip{display:none;position:absolute;left:50%;bottom:34px;transform:translateX(-50%);width:min(280px,70vw);background:#0b0f14;border:1px solid #374151;border-radius:8px;padding:10px 12px;color:#e5e7eb;font-size:13px;font-weight:400;line-height:1.45;text-align:left;z-index:5;cursor:default;pointer-events:none}
.ar-pz-review .ar-pz-mk .ar-pz-tip{width:min(440px,90vw);font-size:18px;line-height:1.55;padding:12px 14px;pointer-events:auto}
.ar-pz-mk .ar-pz-tip .src-row{display:flex;gap:8px;align-items:center;margin-bottom:6px}
.ar-pz-mk .ar-pz-tip .src{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9ca3af;font-weight:700}
.ar-pz-review .ar-pz-mk .ar-pz-tip .src{font-size:14px}
.ar-pz-mk .ar-pz-tip::after{content:"";position:absolute;left:50%;bottom:-6px;transform:translateX(-50%);border:6px solid transparent;border-top-color:#374151;border-bottom:0}
.ar-pz-mk.b .ar-pz-tip::after{bottom:auto;top:-6px;border-top:0;border-bottom-color:#374151}
.ar-pz-mk:hover .ar-pz-tip,.ar-pz-mk.open .ar-pz-tip{display:block}
.ar-pz-review .ar-pz-mk:hover:not(.open) .ar-pz-tip{display:none}
.ar-pz-review .ar-pz-mk.open .ar-pz-tip,.ar-pz-review .ar-pz-mk.open:hover .ar-pz-tip{display:block}
.ar-pz-review .ar-pz-mk:hover{box-shadow:0 0 0 2px #fff,0 0 0 4px ${OR}}
.ar-pz-review .ar-pz-mk.open{width:34px !important;height:34px !important;font-size:15px;z-index:6;box-shadow:0 0 0 3px ${OR},0 0 0 5px rgba(255,255,255,.9)}
.ar-pz-mk.sel{box-shadow:0 0 0 3px ${OR},0 0 0 5px rgba(255,255,255,.9)}
.ar-pz-has-open .ar-pz-mk:not(.open){opacity:.5}
.ar-pz-mk.r .ar-pz-tip{left:auto;right:-8px;transform:none}.ar-pz-mk.l .ar-pz-tip{left:-8px;transform:none}.ar-pz-mk.b .ar-pz-tip{bottom:auto;top:34px}
.ar-pz-mk.r .ar-pz-tip::after{left:auto;right:14px;transform:none}.ar-pz-mk.l .ar-pz-tip::after{left:14px;transform:none}
.ar-pz-hide .ar-pz-mk,.ar-pz-hide .ar-pz-dot,.ar-pz-hide .ar-pz-leader{display:none}
.ar-pz-hide-tips .ar-pz-mk .ar-pz-tip{display:none!important}
.ar-pz-card .ar-pz-mk .ar-pz-tip{pointer-events:auto;width:min(300px,78vw)}
.ar-pz-card .ar-pz-mk:hover:not(.open) .ar-pz-tip{display:none}
.ar-pz-card .ar-pz-mk.open .ar-pz-tip,.ar-pz-card .ar-pz-mk.open:hover .ar-pz-tip{display:block}
.ar-pz-card.ar-pz-has-open .ar-pz-mk:not(.open),.ar-pz-fig.ar-pz-card.ar-pz-has-open .ar-pz-mk:not(.open){z-index:8}
.ar-pz-tip-close{margin-left:auto;flex:0 0 28px;width:28px;height:28px;border:1px solid #374151;background:transparent;color:#e5e7eb;border-radius:6px;font:700 16px ${FONT};cursor:pointer;line-height:1}
.ar-pz-done{position:absolute;right:-8px;top:-8px;width:14px;height:14px;border-radius:50%;font-size:9px;display:none;align-items:center;justify-content:center;color:#0b0f14;font-weight:700}
.ar-pz-mk.ok .ar-pz-done{display:flex;background:#22c55e}.ar-pz-mk.no .ar-pz-done{display:flex;background:#f87171}
.ar-pz-dot{position:absolute;width:6px;height:6px;border-radius:50%;background:#f9fafb;border:1px solid #0b0f14;transform:translate(-50%,-50%);z-index:1;pointer-events:none;box-sizing:border-box}
.ar-pz-leader{position:absolute;height:1.5px;background:rgba(249,250,251,.8);box-shadow:0 0 0 1px #0b0f14;transform-origin:0 50%;z-index:1;pointer-events:none}
.ar-pz-rv{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}
.ar-pz-rv button{font-family:${FONT};font-size:13px;font-weight:700;border-radius:6px;padding:6px 10px;min-height:32px;cursor:pointer;background:transparent;color:#f9fafb;border:1px solid #374151}
.ar-pz-review .ar-pz-rv button{font-size:16px;min-height:44px;padding:8px 12px}
.ar-pz-rv .ag.on{background:#064e3b;border-color:#22c55e;color:#6ee7b7}
.ar-pz-rv .dg.on{background:#450a0a;border-color:#f87171;color:#fca5a5}
.ar-pz-rv textarea{width:100%;min-height:60px;margin-top:8px;background:#000;color:#fff;border:1px solid #374151;border-radius:6px;font-family:${FONT};font-size:13px;padding:6px;display:none;box-sizing:border-box}
.ar-pz-review .ar-pz-rv textarea{min-height:6.4em;font-size:16px;padding:8px}
.ar-pz-rv.dis textarea{display:block}
.ar-pz-rv .sv{display:none;background:${OR};border-color:${OR};color:#0b0f14}
.ar-pz-rv.dis .sv{display:inline-block}
.ar-pz-btn{font-family:${FONT};font-size:14px;border-radius:8px;padding:8px 12px;min-height:40px;border:1px solid #374151;background:transparent;color:#f9fafb;cursor:pointer}
.ar-pz-btn.on{border-color:${OR};color:${OR}}
.ar-pz-lb{position:fixed;inset:0;width:auto;max-width:none;min-width:0;box-sizing:border-box;overflow:hidden;background:rgba(0,0,0,.92);display:none;flex-direction:column;z-index:80;font-family:${FONT}}
.ar-pz-lb.open{display:flex}
.ar-pz-lbbar{display:flex;justify-content:flex-end;align-items:center;padding:10px 16px;gap:8px;flex-wrap:wrap;min-width:0;max-width:100%;width:100%;box-sizing:border-box}
.ar-pz-lbhint{margin-right:auto;min-width:0;flex:1 1 220px;display:flex;flex-direction:column;gap:2px;color:#fff;font-size:14px;font-weight:400}
.ar-pz-lbnote{color:#9ca3af;font-size:13px;font-weight:400;line-height:1.35;max-width:36em}
.ar-pz-lbtools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;min-width:0;justify-content:flex-end}
.ar-pz-lbtools .ar-pz-btn{flex:0 0 auto;white-space:nowrap}
.ar-pz-lbbody{display:flex;flex:1;min-width:0;min-height:0;width:100%;overflow:hidden;align-items:stretch;box-sizing:border-box}
.ar-pz-lbview{flex:1;min-width:0;overflow:hidden;position:relative;cursor:grab;touch-action:none}
.ar-pz-lb.has-aside .ar-pz-lbview{flex:1 1 65%;max-width:65%;min-width:0}
.ar-pz-lbaside{flex:1 1 35%;max-width:35%;min-width:0;box-sizing:border-box;overflow:auto;background:#131a22;border-left:1px solid #2a3542;padding:14px 16px}
.ar-pz-sheet-toggle{display:none}
.ar-pz-lb.draw .ar-pz-lbview{cursor:crosshair}
.ar-pz-lb.draw .ar-pz-lbinner canvas{z-index:10}
.ar-pz-lb.draw .ar-pz-lbinner .ar-pz-mk{pointer-events:none!important}
.ar-pz-lbinner{position:absolute;left:0;top:0;transform-origin:0 0}
.ar-pz-lbinner img{display:block}
.ar-pz-lbinner .ar-pz-mk{width:22px;height:22px;font-size:12px}
@media (max-width:768px){
.ar-pz-lb.has-aside .ar-pz-lbbody{flex-direction:column}
.ar-pz-lb.has-aside .ar-pz-lbview{flex:1 1 52%;max-width:none;min-height:38vh}
.ar-pz-lbaside{flex:0 0 auto;max-width:none;width:100%;max-height:42vh;border-left:0;border-top:1px solid #2a3542}
.ar-pz-lbaside.collapsed{max-height:48px;overflow:hidden}
.ar-pz-sheet-toggle{display:block;width:100%;margin:0 0 8px;background:#243041;color:#e6ebf1;border:1px solid #2a3542;border-radius:6px;padding:8px 12px;font:700 13px ${FONT};cursor:pointer}
}
.ar-pz-go{color:#f9fafb;font-weight:700;text-decoration:underline dotted ${OR};text-underline-offset:4px;text-decoration-thickness:2px;cursor:pointer}
.ar-pz-go::after{content:" ⤢";color:${OR};font-size:12px}
.ar-pz-go:hover{color:${OR}}
.ar-pz-circ{position:absolute;border:2px dashed #93c5fd;border-radius:50%;box-sizing:border-box;z-index:3;pointer-events:none}
.ar-pz-circ span{position:absolute;top:-22px;left:50%;transform:translateX(-50%);background:#93c5fd;color:#0b0f14;font:700 11px Arial;padding:2px 6px;border-radius:10px;white-space:nowrap}
.ar-pz-fig.draw{cursor:crosshair}
.ar-pz-fig.draw canvas{z-index:10}
.ar-pz-fig.draw .ar-pz-mk,.ar-pz-fig.draw-pass .ar-pz-mk{pointer-events:none!important}
.ar-pz-num{width:22px;height:22px;border-radius:50%;flex:0 0 22px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#0b0f14;font-family:${FONT}}
.ar-pz-review .ar-pz-num{width:28px;height:28px;flex:0 0 28px;font-size:14px}
.ar-pz-num.warn{background:${WARN}}.ar-pz-num.main{background:${MAIN}}
@media (max-width:520px){
.ar-pz-review .ar-pz-mk.open .ar-pz-tip,.ar-pz-card .ar-pz-mk.open .ar-pz-tip{position:fixed;left:5vw!important;right:5vw!important;width:90vw!important;max-width:90vw!important;bottom:12px!important;top:auto!important;transform:none!important;z-index:100}
.ar-pz-review .ar-pz-mk.open .ar-pz-tip::after,.ar-pz-card .ar-pz-mk.open .ar-pz-tip::after{display:none}
}
`;

function isTypingTarget(el) {
  if (!el) return false;
  const node = el.nodeType === 3 ? el.parentElement : el;
  if (!node || !node.closest) return false;
  const tag = String(node.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return !!node.closest('textarea, input, select, [contenteditable="true"]');
}

/** invScale = 1/zoom. Offsets are divided so screen distance stays constant under parent scale. */
function markerTransform(dx, dy, invScale) {
  const inv = invScale == null ? 1 : invScale;
  const ox = (dx || 0) * inv;
  const oy = (dy || 0) * inv;
  return `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px)) scale(${inv})`;
}

function LeaderBits({ m }) {
  const dx = m.dx || 0;
  const dy = m.dy || 0;
  if (!dx && !dy) return null;
  const len = Math.sqrt(dx * dx + dy * dy);
  const visible = Math.max(0, len - 13);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <>
      <span
        className="ar-pz-dot"
        data-counter-scale="1"
        style={{ left: `${m.ox}%`, top: `${m.oy}%` }}
      />
      <span
        className="ar-pz-leader"
        data-counter-scale="1"
        style={{
          left: `${m.ox}%`,
          top: `${m.oy}%`,
          width: visible,
          transform: `translate(0, -50%) rotate(${angle}deg)`
        }}
      />
    </>
  );
}

function CircleShapes({ circles }) {
  return (circles || []).map((c) => (
    <span
      key={c.n}
      className="ar-pz-circ"
      data-testid={`mf-photo-circ-${c.n}`}
      style={{
        left: `${c.x * 100}%`,
        top: `${c.y * 100}%`,
        width: `${c.rx * 200}%`,
        height: `${c.ry * 200}%`,
        marginLeft: `${-c.rx * 100}%`,
        marginTop: `${-c.ry * 100}%`
      }}
    >
      <span>{c.n}{c.label ? ` · ${c.label}` : ''}</span>
    </span>
  ));
}

function CircleDrawHost({ enabled, onDrawn, extraClass = '', onClick, children }) {
  const drag = useRef(null);
  const [preview, setPreview] = useState(null);

  function pt(e) {
    return fracPoint(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
  }

  function down(e) {
    if (!enabled) return;
    e.stopPropagation();
    e.preventDefault();
    drag.current = pt(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_e) { /* ignore */ }
  }

  function move(e) {
    if (!enabled || !drag.current) return;
    setPreview({ n: '…', ...ellipseFromDrag(drag.current, pt(e)), label: '' });
  }

  function up(e) {
    if (!enabled || !drag.current) return;
    const shape = ellipseFromDrag(drag.current, pt(e));
    drag.current = null;
    setPreview(null);
    if (onDrawn) onDrawn(shape);
  }

  return (
    <div
      className={`ar-pz-fig${enabled ? ' draw' : ''}${extraClass}`}
      data-testid={enabled ? 'mf-draw-surface' : undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => { drag.current = null; setPreview(null); }}
      onClick={(e) => {
        if (enabled) e.stopPropagation();
        else if (onClick) onClick(e);
      }}
      role="presentation"
    >
      {children}
      {preview ? <CircleShapes circles={[preview]} /> : null}
    </div>
  );
}

function markStatus(findingMarks, m) {
  const hit = (findingMarks || []).find((f) => f.kind === m.markKind && f.index === m.markIndex);
  if (!hit?.mark) return { cls: '', done: '' };
  if (hit.mark === 'agree') return { cls: 'ok', done: '✓' };
  if (hit.mark === 'wrong') return { cls: 'no', done: '✗' };
  return { cls: '', done: '' };
}

function MarkerReviewActions({ m, findingMarks, onFindingMark, onDone }) {
  const hit = (findingMarks || []).find((f) => f.kind === m.markKind && f.index === m.markIndex);
  const [disagree, setDisagree] = useState(hit?.mark === 'wrong');
  const [note, setNote] = useState(hit?.note || hit?.correction || '');
  const dirty = useRef(false);
  const taRef = useRef(null);
  useEffect(() => {
    if (dirty.current) return;
    setDisagree(hit?.mark === 'wrong');
    setNote(hit?.note || hit?.correction || '');
  }, [hit?.mark, hit?.note, hit?.correction]);
  useEffect(() => {
    if (disagree && taRef.current) taRef.current.focus();
  }, [disagree]);

  return (
    <span
      className={`ar-pz-rv${disagree ? ' dis' : ''}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={`ag${hit?.mark === 'agree' ? ' on' : ''}`}
        title={ADMIN_TIPS.markerAgree}
        onClick={() => {
          dirty.current = false;
          setDisagree(false);
          onFindingMark?.({ kind: m.markKind, index: m.markIndex, mark: 'agree', note: '', text: m.text });
          onDone?.();
        }}
      >
        Agree ✓
      </button>
      <button
        type="button"
        className={`dg${disagree || hit?.mark === 'wrong' ? ' on' : ''}`}
        title={ADMIN_TIPS.markerDisagree}
        onClick={() => setDisagree(true)}
      >
        Disagree ✗
      </button>
      <textarea
        ref={taRef}
        rows={4}
        placeholder="What did it get wrong or miss?"
        value={note}
        onChange={(e) => {
          dirty.current = true;
          setNote(e.target.value);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <button
        type="button"
        className="sv"
        title={ADMIN_TIPS.markerSave}
        onClick={() => {
          dirty.current = false;
          onFindingMark?.({ kind: m.markKind, index: m.markIndex, mark: 'wrong', note, text: m.text });
          onDone?.();
        }}
      >
        Save
      </button>
    </span>
  );
}

function clampTipToViewport(tip) {
  if (!tip) return;
  const pad = 8;
  tip.style.maxWidth = `${Math.max(160, window.innerWidth - pad * 2)}px`;
  tip.style.marginLeft = '0px';
  tip.style.marginTop = '0px';
  const r = tip.getBoundingClientRect();
  let dx = 0;
  let dy = 0;
  if (r.left < pad) dx = pad - r.left;
  if (r.right > window.innerWidth - pad) dx += (window.innerWidth - pad) - r.right;
  if (r.top < pad) dy = pad - r.top;
  if (r.bottom > window.innerHeight - pad) dy += (window.innerHeight - pad) - r.bottom;
  tip.style.marginLeft = `${dx}px`;
  tip.style.marginTop = `${dy}px`;
}

function cardMarkOf(hit) {
  if (!hit) return {};
  return {
    mark: hit.mark === 'wrong' ? 'not_right' : hit.mark,
    comment: hit.comment || hit.note || hit.correction || ''
  };
}

function MarkerNode({ m, openId, setOpenId, reviewMode, markCard, findingMarks, onFindingMark, highlightId, onActivate, pickOnly = false }) {
  const open = !pickOnly && openId === m.id;
  const tipRef = useRef(null);
  const st = markStatus(findingMarks, m);
  const sticky = !!(reviewMode || markCard);
  const dim = !!(sticky && openId && !open);
  const active = !!(sticky && open) || highlightId === m.id;
  const dx = m.dx || 0;
  const dy = m.dy || 0;
  useLayoutEffect(() => {
    if (!open) return undefined;
    const tip = tipRef.current;
    clampTipToViewport(tip);
    const onWin = () => clampTipToViewport(tip);
    window.addEventListener('resize', onWin);
    return () => window.removeEventListener('resize', onWin);
  }, [open, reviewMode, markCard]);
  const hit = (findingMarks || []).find((f) => f.kind === m.markKind && f.index === m.markIndex);
  function emitCard(nextMark, comment) {
    const mapped = nextMark === 'not_right' ? 'wrong' : nextMark;
    const finalMark = mapped != null ? mapped : (hit?.mark || null);
    const cmt = comment != null ? comment : (hit?.comment || hit?.note || hit?.correction || '');
    if (!finalMark && !String(cmt).trim()) {
      onFindingMark?.({ kind: m.markKind, index: m.markIndex, mark: null, comment: '', note: '', text: m.text });
      return;
    }
    onFindingMark?.({
      kind: m.markKind,
      index: m.markIndex,
      mark: finalMark,
      comment: cmt,
      note: cmt,
      text: m.text
    });
  }
  return (
    <>
      <LeaderBits m={m} />
      <div
        className={`ar-pz-mk ${m.kind} ${m.tipClass || ''} ${st.cls}${open ? ' open' : ''}${highlightId === m.id ? ' sel' : ''}`}
        style={{
          left: `${m.ox != null ? m.ox : m.x}%`,
          top: `${m.oy != null ? m.oy : m.y}%`,
          transform: markerTransform(dx, dy, 1),
          opacity: dim ? 0.5 : 1,
          width: active ? 34 : undefined,
          height: active ? 34 : undefined,
          zIndex: active ? 6 : undefined,
          boxShadow: active ? `0 0 0 3px ${OR}, 0 0 0 5px rgba(255,255,255,.9)` : undefined
        }}
        data-testid={`mf-marker-${m.id}`}
        data-n={m.id}
        data-dx={dx}
        data-dy={dy}
        data-mark-kind={m.markKind}
        data-mark-index={m.markIndex}
        data-dim={dim ? '1' : '0'}
        role="button"
        tabIndex={0}
        onMouseLeave={() => {
          if (!sticky) setOpenId(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (pickOnly) {
            onActivate?.(m);
            return;
          }
          const next = open ? null : m.id;
          setOpenId(next);
          if (next && onActivate) onActivate(m);
        }}
        onKeyDown={(e) => {
          if (isTypingTarget(e.target)) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (pickOnly) {
              onActivate?.(m);
              return;
            }
            const next = open ? null : m.id;
            setOpenId(next);
            if (next && onActivate) onActivate(m);
          }
        }}
      >
        {m.glyph}
        <span className="ar-pz-done">{st.done}</span>
        <span ref={tipRef} className="ar-pz-tip" data-testid="mf-marker-tip" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <span className="src-row">
            <span className={`ar-pz-num ${m.kind === 'main' ? 'main' : 'warn'}`}>{m.glyph}</span>
            <span className="src">{m.src}</span>
            {markCard ? (
              <button
                type="button"
                className="ar-pz-tip-close"
                aria-label="Close"
                data-testid={`admin-card-close-${m.id}`}
                onClick={(e) => { e.stopPropagation(); setOpenId(null); }}
              >
                ×
              </button>
            ) : null}
          </span>
          {m.text}
          {reviewMode ? (
            <MarkerReviewActions
              m={m}
              findingMarks={findingMarks}
              onFindingMark={onFindingMark}
              onDone={() => setOpenId(null)}
            />
          ) : null}
          {markCard ? (
            <PointMarkActions
              mark={cardMarkOf(hit)}
              agreeId={`admin-card-agree-${m.id}`}
              notRightId={`admin-card-not-right-${m.id}`}
              commentId={`admin-card-comment-${m.id}`}
              onMark={(next) => {
                emitCard(next, cardMarkOf(hit).comment);
                if (next === 'agree') setOpenId(null);
              }}
              onComment={(text) => emitCard(hit?.mark === 'wrong' ? 'not_right' : hit?.mark, text)}
              onDone={() => setOpenId(null)}
            />
          ) : null}
        </span>
      </div>
    </>
  );
}

function zoomHint() {
  if (typeof window === 'undefined') return 'Scroll to zoom · drag to move · click to close';
  return window.matchMedia('(pointer: coarse)').matches
    ? 'Pinch to zoom · drag to move · tap to close'
    : 'Scroll to zoom · drag to move · click to close';
}

function viewZoomNote(viewW, origW, origH) {
  if (!viewW) return '';
  const size = origW && origH
    ? ` to ${viewW} pixels (your original is ${origW} × ${origH})`
    : ` to ${viewW} pixels`;
  return `This view is reduced${size}, so zoom is not necessarily a reflection of resolution or sharpness against the original.`;
}

function LightboxLayer({
  src, natW, origW = 0, origH = 0, markers, markersOn, setMarkersOn, hasMarkers, focusId, setFocusId, onClose, open,
  reviewMode, markCard, findingMarks, onFindingMark, highlightId, onActivate,
  aside = null, circleEdit = null
}) {
  const viewRef = useRef(null);
  const innerRef = useRef(null);
  const imgRef = useRef(null);
  const state = useRef({ s: 1, tx: 0, ty: 0, fit: 1, drag: null, pinch: null, press: null });
  const pointers = useRef(new Map());
  const [zoomPct, setZoomPct] = useState(100);
  const [hint, setHint] = useState(zoomHint);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [viewW, setViewW] = useState(0);
  const drawing = !!(circleEdit && circleEdit.allowDraw);

  const apply = useCallback(() => {
    const { s, tx, ty } = state.current;
    const el = innerRef.current;
    if (!el) return;
    el.style.transform = `translate(${tx}px,${ty}px) scale(${s})`;
    const inv = 1 / s;
    el.querySelectorAll('.ar-pz-mk').forEach((node) => {
      const dx = Number(node.getAttribute('data-dx')) || 0;
      const dy = Number(node.getAttribute('data-dy')) || 0;
      node.style.transform = markerTransform(dx, dy, inv);
    });
    el.querySelectorAll('[data-counter-scale="1"]').forEach((node) => {
      if (node.classList.contains('ar-pz-leader')) {
        const base = node.style.transform || '';
        const cleaned = base.replace(/\s*scale\([^)]*\)/g, '').trim();
        node.style.transform = `${cleaned} scale(${inv})`.trim();
      } else {
        node.style.transform = `translate(-50%,-50%) scale(${inv})`;
      }
    });
    setZoomPct(Math.round(s * 100));
  }, []);

  const doFit = useCallback(() => {
    const view = viewRef.current;
    const img = imgRef.current;
    if (!view || !img || !natW) return;
    const r = (img.naturalHeight || 1) / (img.naturalWidth || 1);
    img.style.width = `${natW}px`;
    img.style.height = `${natW * r}px`;
    const fit = Math.min(view.clientWidth / natW, view.clientHeight / (natW * r));
    state.current.fit = fit;
    state.current.s = fit;
    state.current.tx = (view.clientWidth - natW * fit) / 2;
    state.current.ty = (view.clientHeight - natW * r * fit) / 2;
    apply();
  }, [natW, apply]);

  const zoomAt = useCallback((factor, cx, cy) => {
    const st = state.current;
    // Floor is min(fit, 1) so Actual size (100%) works when Fit is already > 1 on large screens.
    const minZ = Math.min(st.fit, 1);
    const ns = Math.min(4, Math.max(minZ, st.s * factor));
    st.tx = cx - (cx - st.tx) * (ns / st.s);
    st.ty = cy - (cy - st.ty) * (ns / st.s);
    st.s = ns;
    apply();
  }, [apply]);

  const focusMarker = useCallback((id) => {
    const view = viewRef.current;
    const img = imgRef.current;
    const m = markers.find((x) => x.id === id);
    if (!view || !img || !m || !natW) return;
    const r = (img.naturalHeight || 1) / (img.naturalWidth || 1);
    const st = state.current;
    const ns = Math.max(st.fit * 2.5, Math.min(4, st.fit * 2.5));
    st.s = ns;
    st.tx = view.clientWidth / 2 - (m.x / 100) * natW * ns;
    st.ty = view.clientHeight / 2 - (m.y / 100) * natW * r * ns;
    apply();
    setFocusId(id);
  }, [markers, natW, apply, setFocusId]);

  useEffect(() => {
    if (!open) return undefined;
    setHint(zoomHint());
    setSheetOpen(true);
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        doFit();
        if (focusId != null) focusMarker(focusId);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, focusId, doFit, focusMarker]);

  useEffect(() => {
    if (!open) return undefined;
    const view = viewRef.current;
    if (!view || typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(() => {
      if (Math.abs(state.current.s - state.current.fit) < 0.03) doFit();
    });
    ro.observe(view);
    return () => ro.disconnect();
  }, [open, doFit]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (isTypingTarget(e.target)) return;
      if (focusId != null) {
        setFocusId(null);
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, focusId, setFocusId]);

  // Non-passive wheel so preventDefault works in Chrome/Edge
  useEffect(() => {
    if (!open) return undefined;
    const view = viewRef.current;
    if (!view) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = view.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    view.addEventListener('wheel', onWheel, { passive: false });
    return () => view.removeEventListener('wheel', onWheel);
  }, [open, zoomAt]);

  if (!open) return null;

  const mid = () => ({
    x: (viewRef.current?.clientWidth || 0) / 2,
    y: (viewRef.current?.clientHeight || 0) / 2
  });
  const resNote = viewZoomNote(viewW, origW, origH);

  return (
    <div className={`ar-pz-lb open${aside ? ' has-aside' : ''}${drawing ? ' draw' : ''}`} role="dialog" aria-modal="true" aria-label="Zoom viewer" onClick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
    >
      <div className="ar-pz-lbbar">
        <span className="ar-pz-lbhint">
          {hint}
          {resNote ? <span className="ar-pz-lbnote" data-testid="ar-pz-res-note">{resNote}</span> : null}
        </span>
        <div className="ar-pz-lbtools">
          <span style={{ color: '#f9fafb', fontSize: 14, fontFamily: FONT, fontWeight: 400 }} aria-live="polite">
            Zoom {zoomPct}%
          </span>
          <button type="button" className="ar-pz-btn" onClick={() => { const m = mid(); zoomAt(1 / 1.5, m.x, m.y); }}>−</button>
          <button type="button" className="ar-pz-btn" onClick={() => { const m = mid(); zoomAt(1.5, m.x, m.y); }}>+</button>
          <button type="button" className="ar-pz-btn" onClick={() => { const m = mid(); zoomAt(1 / state.current.s, m.x, m.y); }}>Actual size</button>
          <button type="button" className="ar-pz-btn" onClick={doFit}>Fit</button>
          {hasMarkers ? (
            <button type="button" className={`ar-pz-btn${markersOn ? ' on' : ''}`} title={ADMIN_TIPS.markersToggle} onClick={() => setMarkersOn(!markersOn)}>
              {markersOn ? 'Markers on' : 'Markers off'}
            </button>
          ) : null}
          <button type="button" className="ar-pz-btn" data-testid="mf-zoom-close" onClick={onClose}>Close ✕</button>
        </div>
      </div>
      <div className="ar-pz-lbbody">
      <div
        className="ar-pz-lbview"
        ref={viewRef}
        onPointerDown={(e) => {
          if (drawing) {
            if (e.target.closest('.ar-pz-mk') || e.target.closest('canvas')) return;
            return;
          }
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2) {
            const pts = [...pointers.current.values()];
            const dx = pts[0].x - pts[1].x;
            const dy = pts[0].y - pts[1].y;
            state.current.pinch = { dist: Math.sqrt(dx * dx + dy * dy), s: state.current.s };
            state.current.drag = null;
            state.current.press = null;
            return;
          }
          if (e.target.closest('.ar-pz-mk')) {
            state.current.press = null;
            return;
          }
          state.current.press = { x: e.clientX, y: e.clientY, moved: false };
          state.current.drag = { x: e.clientX - state.current.tx, y: e.clientY - state.current.ty };
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.style.cursor = 'grabbing';
        }}
        onPointerMove={(e) => {
          if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (state.current.press) {
            const dx = e.clientX - state.current.press.x;
            const dy = e.clientY - state.current.press.y;
            if (Math.sqrt(dx * dx + dy * dy) >= 5) state.current.press.moved = true;
          }
          if (state.current.pinch && pointers.current.size === 2) {
            const pts = [...pointers.current.values()];
            const dx = pts[0].x - pts[1].x;
            const dy = pts[0].y - pts[1].y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const factor = dist / (state.current.pinch.dist || dist);
            const cx = (pts[0].x + pts[1].x) / 2;
            const cy = (pts[0].y + pts[1].y) / 2;
            const r = viewRef.current.getBoundingClientRect();
            const target = state.current.pinch.s * factor;
            if (state.current.s > 0) zoomAt(target / state.current.s, cx - r.left, cy - r.top);
            return;
          }
          const d = state.current.drag;
          if (!d) return;
          state.current.tx = e.clientX - d.x;
          state.current.ty = e.clientY - d.y;
          apply();
        }}
        onPointerUp={(e) => {
          const press = state.current.press;
          pointers.current.delete(e.pointerId);
          state.current.pinch = null;
          state.current.drag = null;
          state.current.press = null;
          e.currentTarget.style.cursor = drawing ? 'crosshair' : 'grab';
          if (drawing) return;
          if (press && !press.moved && !e.target.closest('.ar-pz-mk')) onClose();
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          state.current.pinch = null;
          state.current.drag = null;
          state.current.press = null;
        }}
      >
        <div className={`ar-pz-lbinner${markersOn ? '' : ' ar-pz-hide'}${reviewMode ? ' ar-pz-review' : ''}${markCard ? ' ar-pz-card' : ''}${(reviewMode || markCard) && focusId ? ' ar-pz-has-open' : ''}${drawing ? ' draw' : ''}${aside ? ' ar-pz-hide-tips' : ''}`} ref={innerRef}>
          <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => {
              setViewW(e.currentTarget.naturalWidth || 0);
              doFit();
            }}
          />
          {markers.map((m) => (
            <MarkerNode
              key={m.id}
              m={m}
              openId={focusId}
              setOpenId={setFocusId}
              reviewMode={reviewMode}
              markCard={markCard}
              findingMarks={findingMarks}
              onFindingMark={onFindingMark}
              highlightId={highlightId}
              onActivate={onActivate}
            />
          ))}
          {circleEdit ? (
            <CircleCanvas
              overlay
              shapes={circleEdit.shapes}
              setShapes={circleEdit.setShapes}
              overlayShapes={circleEdit.overlayShapes || []}
              selected={circleEdit.selected}
              onSelect={circleEdit.onSelect}
              idKind={circleEdit.idKind || 'letter'}
              readOnly={!drawing || !!circleEdit.readOnly}
              allowDraw={drawing}
              testId={drawing ? 'mf-draw-surface' : 'mf-zoom-circle-canvas'}
            />
          ) : null}
        </div>
      </div>
      {aside ? (
        <aside className={`ar-pz-lbaside${sheetOpen ? '' : ' collapsed'}`} data-testid="mf-zoom-aside">
          <button type="button" className="ar-pz-sheet-toggle" data-testid="mf-zoom-sheet" onClick={() => setSheetOpen((v) => !v)}>
            {sheetOpen ? 'Hide feedback' : 'Show feedback'}
          </button>
          {aside}
        </aside>
      ) : null}
      </div>
    </div>
  );
}

function PhotoFig({
  src, natWProp, setNatW, extra, markers, openId, setOpenId, reviewMode, markCard,
  findingMarks, onFindingMark, highlightId, onActivate, circleEdit,
  drawCircleMode, onCircleDrawn, memberCircles, onZoom
}) {
  const nodes = (
    <>
      <img
        src={src}
        alt=""
        onLoad={(e) => {
          if (!natWProp && e.target.naturalWidth) setNatW(e.target.naturalWidth);
        }}
      />
      {markers.map((m) => (
        <MarkerNode
          key={m.id}
          m={m}
          openId={openId}
          setOpenId={setOpenId}
          reviewMode={reviewMode}
          markCard={markCard}
          findingMarks={findingMarks}
          onFindingMark={onFindingMark}
          highlightId={highlightId}
          onActivate={onActivate}
        />
      ))}
    </>
  );
  if (circleEdit) {
    return (
      <div className={`ar-pz-fig${circleEdit.allowDraw ? ' draw' : ''}${circleEdit.passClicks ? ' draw-pass' : ''}${extra}`} role="presentation">
        {nodes}
        <CircleCanvas
          overlay
          shapes={circleEdit.shapes}
          setShapes={circleEdit.setShapes}
          overlayShapes={circleEdit.overlayShapes || []}
          selected={circleEdit.selected}
          onSelect={circleEdit.onSelect}
          idKind={circleEdit.idKind || 'letter'}
          readOnly={!!circleEdit.readOnly}
          allowDraw={!!circleEdit.allowDraw}
          testId={circleEdit.testId || (circleEdit.allowDraw ? 'mf-draw-surface' : 'mf-circle-canvas')}
        />
      </div>
    );
  }
  return (
    <CircleDrawHost
      enabled={!!drawCircleMode}
      onDrawn={onCircleDrawn}
      extraClass={extra}
      onClick={onZoom}
    >
      {nodes}
      <CircleShapes circles={memberCircles} />
    </CircleDrawHost>
  );
}

/** Hero photo with markers + Zoom button + lightbox. */
export function PhotoWithMarkers({
  src,
  zoomSrc,
  critique,
  natW: natWProp,
  origW = 0,
  origH = 0,
  title = 'Your photo',
  reviewMode = false,
  findingMarks = [],
  onFindingMark = null,
  memberCircles = [],
  drawCircleMode = false,
  onCircleDrawn = null,
  highlightId = null,
  onMarkerActivate = null,
  circleEdit = null,
  markCard = false,
  openMarkerId = null,
  openNonce = 0,
  onMarkerOpenChange = null,
  zoomAside = null,
  onLightboxChange = null
}) {
  const slot = useZoomFeedbackSlot();
  const asideNode = zoomAside || (!markCard ? slot?.aside : null) || null;
  const activate = onMarkerActivate || (!markCard ? slot?.onActivate : null) || null;
  const circles = circleEdit || (!markCard ? slot?.circleEdit : null) || null;
  const hi = highlightId != null ? highlightId : (!markCard ? slot?.highlightId : null);
  const onLb = useCallback((open) => {
    onLightboxChange?.(open);
    if (!markCard) slot?.onLightboxChange?.(open);
  }, [markCard, onLightboxChange, slot]);
  const { markers, byKey } = useMemo(() => buildMarkers(critique), [critique]);
  const hasMarkers = markers.length > 0;
  const [markersOn, setMarkersOn] = useState(true);
  const [openId, setOpenIdRaw] = useState(null);
  const cardSticky = reviewMode || markCard;
  const setOpenId = useCallback((id) => {
    setOpenIdRaw(id);
    if (markCard) onMarkerOpenChange?.(id);
  }, [markCard, onMarkerOpenChange]);
  const [lbOpen, setLbOpen] = useState(false);
  const [lbFocus, setLbFocus] = useState(null);
  const [natW, setNatW] = useState(natWProp || 0);
  const bigSrc = zoomSrc || src;

  useEffect(() => {
    if (natWProp) setNatW(natWProp);
  }, [natWProp]);

  const openZoom = useCallback((markerId) => {
    setLbFocus(markerId || null);
    setLbOpen(true);
    onLb(true);
  }, [onLb]);

  const closeZoom = useCallback(() => {
    setLbOpen(false);
    setLbFocus(null);
    onLb(false);
  }, [onLb]);

  useEffect(() => {
    window.__arPz = {
      openZoom,
      byKey,
      markers,
      highlight: (id, on) => setOpenId(on ? id : null),
      hasMarkers,
      reviewMode
    };
    return () => { delete window.__arPz; };
  }, [openZoom, byKey, markers, hasMarkers, reviewMode]);

  useEffect(() => {
    if (!openId) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (isTypingTarget(e.target)) return;
      setOpenId(null);
    };
    const onPtr = (e) => {
      const node = e.target;
      if (node && node.closest && node.closest('.ar-pz-mk')) return;
      setOpenId(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPtr);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPtr);
    };
  }, [openId]);

  useEffect(() => {
    if (markCard) return undefined;
    if (circles && circles.allowDraw) setOpenId(null);
    return undefined;
  }, [circles && circles.allowDraw, markCard]);

  useEffect(() => {
    if (openMarkerId != null) setOpenIdRaw(openMarkerId);
    if (openMarkerId === null) setOpenIdRaw(null);
  }, [openMarkerId, openNonce]);

  if (!src) {
    return <div style={{ width: '100%', aspectRatio: '3 / 2', background: '#1f2937', borderRadius: 12 }} />;
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className={`${reviewMode ? 'ar-pz-review' : ''}${markCard ? ' ar-pz-card' : ''}${(reviewMode || markCard) && openId ? ' ar-pz-has-open' : ''}`.trim() || undefined} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 12, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9ca3af', fontFamily: FONT, fontWeight: 700 }}>
            {title}{hasMarkers ? ` · ${markers.length} point${markers.length === 1 ? '' : 's'} to look at` : ''}
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            {hasMarkers ? (
              <button type="button" className={`ar-pz-btn${markersOn ? ' on' : ''}`} title={ADMIN_TIPS.markersToggle} onClick={() => setMarkersOn(!markersOn)}>
                {markersOn ? 'Markers on' : 'Markers off'}
              </button>
            ) : null}
            <button type="button" className="ar-pz-btn" onClick={() => openZoom(null)}>Zoom ⤢</button>
          </div>
        </div>
        <PhotoFig
          src={src}
          natWProp={natWProp}
          setNatW={setNatW}
          extra={`${markersOn ? '' : ' ar-pz-hide'}${markCard ? ' ar-pz-card' : ''}${cardSticky && openId ? ' ar-pz-has-open' : ''}${circles && circles.allowDraw && !markCard ? ' ar-pz-hide-tips' : ''}`}
          markers={markers}
          openId={openId}
          setOpenId={setOpenId}
          reviewMode={reviewMode}
          markCard={markCard}
          findingMarks={findingMarks}
          onFindingMark={onFindingMark}
          highlightId={hi}
          onActivate={activate}
          circleEdit={circles && !(asideNode && lbOpen) ? circles : (circles ? { ...circles, allowDraw: false, passClicks: false } : null)}
          drawCircleMode={drawCircleMode}
          onCircleDrawn={onCircleDrawn}
          memberCircles={memberCircles}
          onZoom={() => openZoom(null)}
        />
        <p data-testid="mf-zoom-hint" style={{ margin: 0, fontSize: 13, color: '#9ca3af', fontFamily: FONT }}>
          {circles
            ? (markCard
              ? 'Click a marker to agree or disagree. × or Esc closes the card so you can tap the next one.'
              : 'Use Zoom for a closer look.')
            : hasMarkers
              ? (reviewMode || markCard
                ? 'Click a number to open its card, then Agree or Not right. Click the photo to zoom in.'
                : 'Hover or tap a number to read the point. Click the photo to zoom in.')
              : 'Click the photo to zoom in.'}
        </p>
      </div>
      <LightboxLayer
        open={lbOpen}
        src={bigSrc}
        natW={natW || 1500}
        origW={origW || natWProp || 0}
        origH={origH || 0}
        markers={markers}
        markersOn={markersOn}
        setMarkersOn={setMarkersOn}
        hasMarkers={hasMarkers}
        focusId={lbFocus}
        setFocusId={setLbFocus}
        onClose={closeZoom}
        reviewMode={reviewMode}
        markCard={markCard}
        findingMarks={findingMarks}
        onFindingMark={onFindingMark}
        highlightId={hi}
        onActivate={activate}
        aside={lbOpen && asideNode ? asideNode : null}
        circleEdit={asideNode ? circles : null}
      />
    </>
  );
}

/** Admin circle panel: Zoom only (read-only lightbox, no markers required). */
export function ZoomOnlyButton({ src, natW }) {
  const [open, setOpen] = useState(false);
  const [w, setW] = useState(natW || 0);
  if (!src) return null;
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <button type="button" className="ar-pz-btn" title={ADMIN_TIPS.zoom} onClick={() => setOpen(true)} style={{ marginBottom: 8 }}>
        Zoom ⤢
      </button>
      <img
        src={src}
        alt=""
        style={{ display: 'none' }}
        onLoad={(e) => { if (!natW && e.target.naturalWidth) setW(e.target.naturalWidth); }}
      />
      <LightboxLayer
        open={open}
        src={src}
        natW={w || natW || 1500}
        markers={[]}
        markersOn={false}
        setMarkersOn={() => {}}
        hasMarkers={false}
        focusId={null}
        setFocusId={() => {}}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export function MarkerBadge({ markerId, kind = 'warn' }) {
  if (!markerId) return null;
  const glyph = kind === 'main' ? '!' : String(markerId);
  return <span className={`ar-pz-num ${kind === 'main' ? 'main' : 'warn'}`}>{glyph}</span>;
}

export function MarkerLabelLink({ text, markerId }) {
  if (!markerId) {
    return <strong style={{ color: '#f9fafb' }}>{text}</strong>;
  }
  return (
    <a
      href={`#marker-${markerId}`}
      className="ar-pz-go"
      onClick={(e) => {
        e.preventDefault();
        window.__arPz?.openZoom(markerId);
      }}
      onMouseEnter={() => window.__arPz?.highlight(markerId, true)}
      onMouseLeave={() => window.__arPz?.highlight(markerId, false)}
    >
      {text}
    </a>
  );
}
