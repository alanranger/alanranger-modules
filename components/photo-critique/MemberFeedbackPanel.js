import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PhotoWithMarkers, setZoomFeedbackSlot } from './PhotoZoom';
import { feedbackPoints } from '../../lib/photo-critique/member-feedback';
import {
  authHeaders,
  reloginForCritique,
  reloginIfStale,
  clearStoredSession
} from '../../lib/photo-critique/client-session';
import CritiqueInlineText from './CritiqueInlineText';
import PointMarkActions from './PointMarkActions';

const FONT = 'Arial, Helvetica, sans-serif';
const BRAND = '#E57200';
const OK = '#22c55e';
const WARN = '#f59e0b';
const BLUE = '#93c5fd';
const H = '#e6ebf1';
const MUT = '#9ca3af';
const CARD = '#1a232e';
const LINE = '#2a3542';
const PANEL = '#131a22';

const css = `
.ar-mf{font-family:${FONT};color:${H}}
.ar-mf-wrap{display:grid;grid-template-columns:1.1fr 1fr;gap:18px}
.ar-mf-frame{background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:16px}
.ar-mf-pt{background:${CARD};border:1px solid ${LINE};border-radius:8px;padding:12px;margin-bottom:10px;font-size:13.5px;line-height:1.5}
.ar-mf-head{display:flex;gap:8px;align-items:flex-start}
.ar-mf-badge{flex:0 0 22px;height:22px;border-radius:50%;font:700 11px Arial;display:flex;align-items:center;justify-content:center;color:#111}
.ar-mf-fb{display:flex;gap:8px;margin-top:10px;align-items:center;flex-wrap:wrap}
.ar-mf-btn{background:transparent;border:1px solid ${LINE};color:${H};border-radius:16px;padding:5px 12px;font:700 12.5px Arial;cursor:pointer}
.ar-mf-btn.yes{border-color:${OK};color:${OK};background:#0f2a1a}
.ar-mf-btn.no{border-color:${WARN};color:${WARN};background:#2a1f0f}
.ar-mf-btn:disabled{opacity:.55;cursor:default}
.ar-mf-cmt{width:100%;margin-top:8px;background:#0f151c;border:1px solid ${LINE};border-radius:6px;color:${H};padding:8px;font:13px Arial;min-height:54px;box-sizing:border-box}
.ar-mf-lbl{font-size:12px;color:${MUT};margin-top:8px}
.ar-mf-how{margin:0 0 12px;font-size:14px;line-height:1.45;color:${H};font-weight:400}
.ar-mf-tb{background:#243041;color:${H};border:1px solid ${LINE};border-radius:6px;padding:11px 16px;font:700 14px Arial;cursor:pointer}
.ar-mf-tb.on{background:#1e3a8a;border-color:${BLUE}}
.ar-mf-send{margin-top:12px;background:${BRAND};color:#fff;border:0;border-radius:6px;padding:11px 16px;font:700 14px Arial;cursor:pointer}
.ar-mf-send:disabled{opacity:.55;cursor:default}
.ar-mf-thanks{background:#0f2a1a;border:1px solid #14532d;border-radius:8px;padding:12px 14px;font-size:13.5px;line-height:1.5}
.ar-mf-pt.sel-pt{box-shadow:0 0 0 2px ${BRAND}}
.ar-mf-pt.sel-circ{box-shadow:0 0 0 2px ${BLUE}}
.ar-mf-x{margin-left:auto;background:transparent;border:1px solid ${LINE};color:${H};border-radius:8px;padding:4px 10px;font:700 13px Arial;cursor:pointer}
.ar-mf-x:disabled{opacity:.55;cursor:default}
.ar-mf-modal{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;font-family:${FONT}}
.ar-mf-modal-box{background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:22px 24px;max-width:400px;width:100%;text-align:center;box-sizing:border-box}
.ar-mf-modal-tick{font:700 28px Arial;color:${OK};margin:0 0 8px}
.ar-mf-modal-box p{margin:0 0 16px;font:400 16px/1.45 Arial;color:${H}}
@media(max-width:820px){.ar-mf-wrap{grid-template-columns:1fr}}
`;

function badgeStyle(kind) {
  if (kind === 'main') return { background: BRAND, color: '#fff' };
  if (kind === 'ok') return { background: OK, color: '#111' };
  return { background: WARN, color: '#111' };
}

function PointCard({ point, mark, locked, selected, onSelect, onMark, onComment, readOnlyShare }) {
  const openComment = mark?.openComment || mark?.mark === 'not_right' || !!mark?.comment;
  return (
    <div className={`ar-mf-pt${selected ? ' sel-pt' : ''}`} data-testid={`mf-point-${point.key}`} data-mf-card={point.id} onClick={() => onSelect(point.id)}>
      <div className="ar-mf-head">
        <div className="ar-mf-badge" style={badgeStyle(point.kind)}>{point.kind === 'main' ? '!' : point.id}</div>
        <div>
          <b>{point.label}:</b>
          {' '}
          <CritiqueInlineText text={point.text} />
        </div>
      </div>
      {readOnlyShare ? null : (
        <PointMarkActions
          mark={{ ...mark, openComment }}
          locked={locked}
          agreeId={`mf-agree-${point.key}`}
          notRightId={`mf-not-right-${point.key}`}
          commentId={`mf-comment-${point.key}`}
          onMark={(next, opts) => onMark(point.key, next, opts)}
          onComment={(text) => onComment(point.key, text)}
        />
      )}
    </div>
  );
}

function ConfirmDialog({ kind, onClose }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const fail = kind === 'fail';
  const node = (
    <div
      className="ar-mf-modal"
      data-testid="mf-confirm"
      data-kind={kind}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="mf-confirm-msg"
      onClick={onClose}
    >
      <div className="ar-mf-modal-box" onClick={(e) => e.stopPropagation()}>
        {fail ? null : <div className="ar-mf-modal-tick" aria-hidden="true">✓</div>}
        <p id="mf-confirm-msg" data-testid="mf-confirm-msg">
          {fail
            ? 'Sorry – your feedback didn\'t send. Please try again.'
            : 'Thanks – your feedback has been sent to Alan.'}
        </p>
        <button type="button" className="ar-mf-send" data-testid="mf-confirm-ok" onClick={onClose}>OK</button>
      </div>
    </div>
  );
  if (typeof document === 'undefined') return null;
  return createPortal(node, document.body);
}

function CircleCard({ circle, locked, selected, onSelect, onLabel, onRemove }) {
  return (
    <div className={`ar-mf-pt${selected ? ' sel-circ' : ''}`} style={{ borderColor: BLUE }} data-testid={`mf-circ-${circle.n}`} onClick={() => onSelect(circle.n)}>
      <div className="ar-mf-head">
        <div className="ar-mf-badge" style={{ background: BLUE }}>{circle.n}</div>
        <div style={{ flex: 1 }}>
          <b>Your circle:</b>
          <input
            className="ar-mf-cmt"
            style={{ minHeight: 0, margin: '4px 0 0' }}
            disabled={locked}
            data-testid={`mf-circ-label-${circle.n}`}
            value={circle.label || ''}
            onChange={(e) => onLabel(circle.n, e.target.value)}
          />
        </div>
        <button
          type="button"
          className="ar-mf-x"
          disabled={locked}
          aria-label={`Remove circle ${circle.n}`}
          data-testid={`mf-circ-remove-${circle.n}`}
          onClick={(e) => { e.stopPropagation(); onRemove(circle.n); }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

async function saveFeedback(id, body) {
  if (reloginIfStale()) return { skipped: true };
  const headers = await authHeaders();
  if (!headers.Authorization) {
    if (reloginForCritique()) return { skipped: true };
    throw new Error('login');
  }
  const res = await fetch(`/api/photo-critique/${id}/member-feedback`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body)
  });
  if (res.status === 401) {
    clearStoredSession();
    reloginForCritique();
    return { skipped: true };
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Couldn't save (${res.status})`);
  return json;
}

export default function MemberFeedbackPanel({ id, critique, photo, zoomSrc, natW, origH = 0, readOnlyShare = false }) {
  const points = useMemo(() => feedbackPoints(critique), [critique]);
  const [marks, setMarks] = useState({});
  const [circles, setCircles] = useState([]);
  const [drawOn, setDrawOn] = useState(false);
  const [focus, setFocus] = useState({ kind: null, id: null });
  const [usefulness, setUsefulness] = useState('');
  const [note, setNote] = useState('');
  const [locked, setLocked] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(null);
  const draft = useRef({ marks, circles, usefulness, note });
  const touched = useRef(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  draft.current = { marks, circles, usefulness, note };

  useEffect(() => {
    if (readOnlyShare) return undefined;
    let cancelled = false;
    (async () => {
      const headers = await authHeaders();
      if (!headers.Authorization) return;
      const res = await fetch(`/api/photo-critique/${id}/member-feedback`, { headers });
      const json = await res.json().catch(() => ({}));
      if (cancelled || touched.current || !res.ok || !json.feedback) return;
      const fb = json.feedback;
      const next = {};
      for (const m of fb.point_marks || []) {
        next[m.key] = { mark: m.mark, comment: m.comment || '', openComment: !!m.comment };
      }
      setMarks(next);
      setCircles(fb.circles || []);
      setUsefulness(fb.usefulness || '');
      setNote(fb.note || '');
      setLocked(!!fb.locked_at);
      setSent(true);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [id, readOnlyShare]);

  function onMark(key, mark, opts = {}) {
    touched.current = true;
    setMarks((prev) => {
      const cur = prev[key] || {};
      if (opts.openComment) {
        return { ...prev, [key]: { ...cur, openComment: true } };
      }
      if (opts.toggleComment) {
        return { ...prev, [key]: { ...cur, openComment: !cur.openComment } };
      }
      return { ...prev, [key]: { ...cur, mark, openComment: mark === 'not_right' ? true : cur.openComment } };
    });
  }

  function onComment(key, comment) {
    setMarks((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), comment } }));
  }

  function setCirclesTouched(fn) {
    touched.current = true;
    setCircles((list) => (typeof fn === 'function' ? fn(list) : fn));
  }

  function activatePoint(m) {
    const pid = m.id;
    const key = (m.keys && m.keys[0]) || '';
    setFocus({ kind: 'point', id: pid });
    if (!readOnlyShare && key) onMark(key, null, { openComment: true });
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-mf-card="${pid}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function selectCircle(n) {
    if (locked) return;
    setFocus(n == null ? { kind: null, id: null } : { kind: 'circ', id: n });
    if (n == null) return;
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-testid="mf-circ-${n}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function removeCircle(n) {
    touched.current = true;
    setCircles((list) => list.filter((x) => x.n !== n));
    setFocus((f) => (f.kind === 'circ' && f.id === n ? { kind: null, id: null } : f));
  }

  function undoCircle() {
    setCircles((list) => {
      const next = list.slice(0, -1);
      const gone = list[list.length - 1];
      if (gone) setFocus((f) => (f.kind === 'circ' && f.id === gone.n ? { kind: null, id: null } : f));
      return next;
    });
  }

  async function send() {
    if (busy || locked) return;
    setBusy(true);
    setErr('');
    try {
      const d = draft.current;
      const point_marks = Object.entries(d.marks)
        .filter(([, v]) => v && v.mark)
        .map(([key, v]) => ({ key, mark: v.mark, comment: v.comment || '' }));
      const out = await saveFeedback(id, {
        point_marks,
        circles: d.circles,
        usefulness: d.usefulness || null,
        note: d.note
      });
      if (out?.skipped) return;
      setSent(true);
      setConfirm('ok');
    } catch (e) {
      setErr(e.message || "Couldn't send — try again");
      setConfirm('fail');
    } finally {
      setBusy(false);
    }
  }

  const howto = readOnlyShare
    ? 'Click a number on the photo to read each point. Use Zoom for a closer look.'
    : 'Click a number on the photo to agree, disagree or comment. Use Zoom for a closer look.';

  const zoomHowto = 'Nothing is lost when you close Zoom.';

  const pointCards = points.map((p) => (
    <PointCard
      key={p.key}
      point={p}
      mark={marks[p.key]}
      locked={locked}
      selected={focus.kind === 'point' && focus.id === p.id}
      onSelect={(pid) => setFocus({ kind: 'point', id: pid })}
      onMark={onMark}
      onComment={onComment}
      readOnlyShare={readOnlyShare}
    />
  ));

  const pointsAndSend = (
    <>
      <div style={{ fontWeight: 700, marginBottom: readOnlyShare ? 12 : 4 }}>
        {readOnlyShare ? 'The points to look at' : 'Was this critique right?'}
      </div>
      {readOnlyShare ? (
        pointCards
      ) : (
        <>
          <p style={{ margin: '0 0 12px', color: MUT, fontSize: 13, lineHeight: 1.5 }}>
            Optional. Your feedback goes to Alan and helps improve the tool. It doesn&apos;t change your critique.
          </p>
          <div data-testid="mf-step-1">
            <div style={{ fontWeight: 700 }}>Part 1 – Check its points</div>
            <p className="ar-mf-how">Click a number on the photo, or use the buttons below, to agree, disagree or comment.</p>
            {pointCards}
          </div>
          <div data-testid="mf-step-2" style={{ marginTop: 16 }}>
            <div style={{ fontWeight: 700 }}>Part 2 – Did it miss anything?</div>
            <p className="ar-mf-how">Click Circle something it missed, then drag on the photo to draw round it, and type a few words about it. Undo removes your last circle.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className={`ar-mf-tb${drawOn ? ' on' : ''}`} disabled={locked} data-testid="mf-circle-mode" onClick={() => setDrawOn((v) => !v)}>
                {drawOn ? 'Drawing – drag on the photo' : '◯ Circle something it missed'}
              </button>
              <button type="button" className="ar-mf-tb" disabled={locked || !circles.length} data-testid="mf-undo" onClick={undoCircle}>Undo</button>
            </div>
            <div data-testid="mf-circ-stack" style={{ marginTop: 10 }}>
              {circles.map((c) => (
                <CircleCard
                  key={c.n}
                  circle={c}
                  locked={locked}
                  selected={focus.kind === 'circ' && focus.id === c.n}
                  onSelect={selectCircle}
                  onLabel={(n, label) => setCirclesTouched((list) => list.map((x) => (x.n === n ? { ...x, label } : x)))}
                  onRemove={removeCircle}
                />
              ))}
            </div>
          </div>
          <div data-testid="mf-step-3" style={{ marginTop: 16 }}>
            <div style={{ fontWeight: 700 }}>Part 3 – Overall</div>
            <div style={{ fontWeight: 700, marginTop: 8 }}>Overall, how useful was this critique?</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
              {[
                ['very', 'Very useful'],
                ['quite', 'Quite useful'],
                ['not_very', 'Not very useful']
              ].map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  disabled={locked}
                  data-testid={`mf-useful-${v}`}
                  className={`ar-mf-btn${usefulness === v ? ' yes' : ''}`}
                  onClick={() => { touched.current = true; setUsefulness(v); draft.current = { ...draft.current, usefulness: v }; }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ar-mf-lbl">Anything else? (optional)</div>
            <textarea className="ar-mf-cmt" disabled={locked} data-testid="mf-note" value={note} onChange={(e) => setNote(e.target.value)} />
            {err ? <p style={{ color: WARN, fontSize: 13 }}>{err}</p> : null}
            <button type="button" className="ar-mf-send" disabled={busy || locked} data-testid="mf-send" data-useful={usefulness} onClick={send}>
              {busy ? 'Sending…' : 'Send feedback to Alan'}
            </button>
          </div>
        </>
      )}
    </>
  );

  const zoomAside = (
    <>
      {sent ? <p className="ar-mf-how" data-testid="mf-zoom-sent" style={{ margin: '0 0 8px' }}>Feedback sent ✓</p> : null}
      <p className="ar-mf-how" data-testid="mf-zoom-howto" style={{ margin: '0 0 12px' }}>{zoomHowto}</p>
      {pointsAndSend}
    </>
  );

  useEffect(() => {
    setZoomFeedbackSlot({
      aside: zoomAside,
      circleEdit: readOnlyShare ? null : {
        shapes: circles,
        setShapes: setCirclesTouched,
        selected: focus.kind === 'circ' ? focus.id : null,
        onSelect: selectCircle,
        readOnly: locked,
        allowDraw: drawOn && !locked,
        passClicks: drawOn && !locked,
        idKind: 'letter'
      },
      onActivate: activatePoint,
      highlightId: focus.kind === 'point' ? focus.id : null,
      onLightboxChange: setZoomOpen
    });
  }, [zoomAside, circles, drawOn, locked, readOnlyShare, focus]);
  useEffect(() => () => setZoomFeedbackSlot(null), []);

  return (
    <div className="ar-mf" data-testid="mf-panel">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {confirm ? <ConfirmDialog kind={confirm} onClose={() => setConfirm(null)} /> : null}
      {!readOnlyShare && sent ? (
        <div className="ar-mf-thanks" data-testid="mf-thanks" style={{ marginBottom: 14 }}>
          ✓ Thanks, your feedback has gone to Alan. You can still edit it until he&apos;s reviewed it.
        </div>
      ) : null}
      {!readOnlyShare && locked ? (
        <div className="ar-mf-thanks" data-testid="mf-locked" style={{ marginBottom: 14 }}>
          Alan has reviewed this. Your feedback is now read-only.
        </div>
      ) : null}
      <div className="ar-mf-wrap">
        <div className="ar-mf-frame">
          {readOnlyShare || !locked ? (
            <p className="ar-mf-how" data-testid="mf-howto">{howto}</p>
          ) : null}
          <PhotoWithMarkers
            src={photo}
            zoomSrc={zoomSrc}
            critique={critique}
            natW={natW}
            origW={natW}
            origH={origH}
            title="Your photo"
            highlightId={focus.kind === 'point' ? focus.id : null}
            onMarkerActivate={activatePoint}
            onLightboxChange={setZoomOpen}
            zoomAside={zoomAside}
            circleEdit={readOnlyShare ? undefined : {
              shapes: circles,
              setShapes: setCirclesTouched,
              selected: focus.kind === 'circ' ? focus.id : null,
              onSelect: selectCircle,
              readOnly: locked,
              allowDraw: drawOn && !locked,
              passClicks: drawOn && !locked,
              idKind: 'letter'
            }}
          />
        </div>
        {!zoomOpen ? (
          <div className="ar-mf-frame" data-testid="mf-feedback-column">
            {pointsAndSend}
          </div>
        ) : null}
      </div>
    </div>
  );
}
