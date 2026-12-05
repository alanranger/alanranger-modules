import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../../components/admin/AdminTabs';
import { adminFetch, asArray, getAdminSession } from '../../../../lib/photo-critique/client-session';
import { GAP_TAGS, gbp, ukDateTime, feedbackMeta } from '../../../../lib/photo-critique/critique-ui';

const CARD = { background: 'var(--ar-card)', border: '1px solid var(--ar-border)', borderRadius: 12, padding: 16, marginBottom: 16 };
const H2 = { fontSize: 13, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ar-text-muted)', margin: '0 0 10px' };
const OUTLINE = { background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '8px 14px', fontWeight: 600, fontSize: 13, textDecoration: 'none', display: 'inline-block', cursor: 'pointer' };

function routeLabel(route, source) {
  const m = String(source || '').match(/^suggested_([123])$/);
  if (m) return `Route B, option ${m[1]}`;
  if (route === 'B') return 'Route B';
  return 'Route A';
}

function sourceTag(source) {
  const m = String(source || '').match(/^suggested_([123])$/);
  if (m) return `suggested · option ${m[1]}`;
  return 'own words';
}

function useReviewList() {
  const [toReview, setToReview] = useState([]);
  useEffect(() => {
    adminFetch('/api/admin/critiques')
      .then((r) => r.json())
      .then((d) => setToReview(asArray(d.items).filter((i) => !i.reviewed)))
      .catch(() => {});
  }, []);
  return toReview;
}

function TopBar({ id, toReview, session }) {
  const idx = toReview.findIndex((i) => i.id === id);
  const prev = idx > 0 ? toReview[idx - 1] : null;
  const next = idx >= 0 && idx < toReview.length - 1 ? toReview[idx + 1] : null;
  const memberUrl = session ? `/tools/photo-critique/${id}?session=${encodeURIComponent(session)}` : `/tools/photo-critique/${id}`;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
      <div>
        <Link href="/academy/admin/critiques" style={{ color: 'var(--ar-orange)' }}>← Back to review list</Link>
        {idx >= 0 ? <span style={{ fontSize: 12, color: 'var(--ar-text-muted)', marginLeft: 10 }}>{idx + 1} of {toReview.length} to review</span> : null}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Link href={prev ? `/academy/admin/critiques/${prev.id}` : '#'} style={{ ...OUTLINE, opacity: prev ? 1 : 0.4, pointerEvents: prev ? 'auto' : 'none' }}>‹ Previous</Link>
        <Link href={next ? `/academy/admin/critiques/${next.id}` : '#'} style={{ ...OUTLINE, opacity: next ? 1 : 0.4, pointerEvents: next ? 'auto' : 'none' }}>Next ›</Link>
        <a className="ar-admin-btn" href={memberUrl} target="_blank" rel="noopener noreferrer" style={{ padding: '8px 14px' }}>Open member view ↗</a>
      </div>
    </div>
  );
}

function MetaRow({ label, children }) {
  return (<><div style={{ color: 'var(--ar-text-muted)' }}>{label}</div><div>{children}</div></>);
}

function WhatMemberWasTold({ critique, c }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '6px 10px', fontSize: 13 }}>
      <MetaRow label="Intention">&ldquo;{critique.intention || '(none)'}&rdquo; <span style={{ fontSize: 11, border: '1px solid var(--ar-border)', borderRadius: 5, padding: '1px 7px' }}>{sourceTag(critique.intention_source)}</span></MetaRow>
      <MetaRow label="Main issue">{c.step4?.body || '—'}</MetaRow>
      <MetaRow label="Working">{c.step3?.body || '—'}</MetaRow>
      <MetaRow label="Edits given"><ol style={{ margin: '2px 0 0 18px', padding: 0 }}>{asArray(c.edits).map((e, i) => <li key={i}>{e}</li>)}</ol></MetaRow>
      <MetaRow label="Next time">{c.next_time_habit || '—'}</MetaRow>
    </div>
  );
}

function TechniqueDetails({ c }) {
  const lines = asArray(c.technique_lines);
  const meas = [c.step2?.detail, c.step4?.detail].filter(Boolean);
  if (!lines.length && !meas.length) return null;
  return (
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', color: 'var(--ar-text)' }}>▸ AI technique findings and measurements</summary>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--ar-text-muted)', fontSize: 13 }}>
        {lines.map((f, i) => <li key={i}>{f.ok ? '✓' : '!'} {f.text}{f.detail ? ` — ${f.detail}` : ''}</li>)}
        {meas.map((m, i) => <li key={`m${i}`}>{m}</li>)}
      </ul>
    </details>
  );
}

const CIRC_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

function circGlyph(n) {
  return CIRC_NUMS[Number(n) - 1] || `(${n})`;
}

function normalizeAnnotations(raw) {
  return asArray(raw)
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

function PhotoCard({ photo, annotations, setAnnotations }) {
  const canvasRef = useRef(null);
  const imgRef = useRef(null);
  const drag = useRef(null);
  const [preview, setPreview] = useState(null);

  function redraw(extra) {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    ctx.drawImage(img, 0, 0);
    const list = [...annotations, ...(extra ? [extra] : [])];
    for (const shape of list) {
      const cx = shape.x * canvas.width;
      const cy = shape.y * canvas.height;
      const rx = shape.rx * canvas.width;
      const ry = shape.ry * canvas.height;
      ctx.strokeStyle = '#E57200';
      ctx.lineWidth = Math.max(2, canvas.width * 0.004);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#E57200';
      ctx.font = `bold ${Math.max(14, Math.round(canvas.width * 0.028))}px Arial`;
      ctx.fillText(circGlyph(shape.n), cx + rx + 6, cy - ry);
    }
  }

  useEffect(() => {
    if (!photo || !canvasRef.current) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      redraw(preview);
    };
    img.src = photo;
  }, [photo, annotations, preview]);

  function pointFromEvent(e) {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX ?? e.touches?.[0]?.clientX;
    const clientY = e.clientY ?? e.touches?.[0]?.clientY;
    return {
      x: ((clientX - rect.left) / rect.width),
      y: ((clientY - rect.top) / rect.height)
    };
  }

  function onDown(e) {
    e.preventDefault();
    const p = pointFromEvent(e);
    drag.current = { x0: p.x, y0: p.y };
    setPreview({ n: annotations.length + 1, x: p.x, y: p.y, rx: 0.03, ry: 0.03, label: '' });
  }

  function onMove(e) {
    if (!drag.current) return;
    e.preventDefault();
    const p = pointFromEvent(e);
    const rx = Math.max(0.01, Math.abs(p.x - drag.current.x0));
    const ry = Math.max(0.01, Math.abs(p.y - drag.current.y0));
    const tiny = rx < 0.008 && ry < 0.008;
    setPreview({
      n: annotations.length + 1,
      x: drag.current.x0,
      y: drag.current.y0,
      rx: tiny ? 0.03 : rx,
      ry: tiny ? 0.03 : ry,
      label: ''
    });
  }

  function onUp() {
    if (!drag.current || !preview) {
      drag.current = null;
      setPreview(null);
      return;
    }
    const next = { ...preview, n: annotations.length + 1 };
    setAnnotations((a) => [...a, next]);
    drag.current = null;
    setPreview(null);
  }

  function setLabel(n, label) {
    setAnnotations((a) => a.map((x) => (x.n === n ? { ...x, label } : x)));
  }

  function removeOne(n) {
    setAnnotations((a) => a.filter((x) => x.n !== n).map((x, i) => ({ ...x, n: i + 1 })));
  }

  return (
    <div style={CARD}>
      <h2 style={H2}>The photo (whole frame)</h2>
      {photo ? (
        <canvas
          ref={canvasRef}
          onMouseDown={onDown}
          onMouseMove={onMove}
          onMouseUp={onUp}
          onMouseLeave={onUp}
          onTouchStart={onDown}
          onTouchMove={onMove}
          onTouchEnd={onUp}
          style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', background: '#000', borderRadius: 8, display: 'block', cursor: 'crosshair', touchAction: 'none' }}
        />
      ) : <div style={{ aspectRatio: '3/2', background: '#1f2937', borderRadius: 8 }} />}
      <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '8px 0 10px' }}>
        Press and drag to circle what it missed (orange). Click without dragging for a default circle. Label each below.
      </p>
      {annotations.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {annotations.map((a) => (
            <div key={a.n} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ color: 'var(--ar-orange)', fontWeight: 800, minWidth: 28 }}>{circGlyph(a.n)}</span>
              <input
                value={a.label}
                onChange={(e) => setLabel(a.n, e.target.value)}
                placeholder="What's here? e.g. blown highlight on the beak"
                style={{ flex: 1, background: '#000', border: '1px solid var(--ar-border)', borderRadius: 8, color: '#fff', padding: '8px 10px' }}
              />
              <button type="button" aria-label={`Remove circle ${a.n}`} onClick={() => removeOne(a.n)} style={OUTLINE}>✕</button>
            </div>
          ))}
          <button type="button" onClick={() => setAnnotations([])} style={{ ...OUTLINE, alignSelf: 'flex-start' }}>Clear all</button>
        </div>
      ) : null}
    </div>
  );
}

function FindingsMarksCard({ rows, marks, setMarks, onWrongDiagnosis }) {
  function markFor(row) {
    return marks.find((m) => m.kind === row.kind && m.index === row.index) || null;
  }
  function setMark(row, mark) {
    setMarks((prev) => {
      const rest = prev.filter((m) => !(m.kind === row.kind && m.index === row.index));
      if (!mark) return rest;
      const existing = markFor(row);
      const next = { kind: row.kind, index: row.index, text: row.text, mark, correction: existing?.correction || '' };
      if (row.kind === 'diagnosis' && mark === 'wrong') onWrongDiagnosis?.();
      return [...rest, next];
    });
  }
  function setCorrection(row, correction) {
    setMarks((prev) => {
      const existing = markFor(row);
      if (!existing) return prev;
      return prev.map((m) => (m.kind === row.kind && m.index === row.index ? { ...m, correction } : m));
    });
  }
  const btn = (on, ok) => ({
    width: 36, height: 36, borderRadius: 6, cursor: 'pointer', fontWeight: 800,
    border: `1px solid ${on ? (ok ? '#22c55e' : '#ef4444') : 'var(--ar-border)'}`,
    background: on ? (ok ? '#14532d' : '#7f1d1d') : 'transparent',
    color: on ? (ok ? '#86efac' : '#fecaca') : 'var(--ar-text)'
  });
  return (
    <div style={CARD}>
      <h2 style={H2}>Its findings: tick or cross each</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows.map((row) => {
          const m = markFor(row);
          return (
            <div key={`${row.kind}-${row.index}`} style={{ borderTop: '1px solid var(--ar-border)', paddingTop: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <button type="button" aria-label="Agree" onClick={() => setMark(row, m?.mark === 'agree' ? null : 'agree')} style={btn(m?.mark === 'agree', true)}>✓</button>
                <button type="button" aria-label="Wrong" onClick={() => setMark(row, m?.mark === 'wrong' ? null : 'wrong')} style={btn(m?.mark === 'wrong', false)}>✗</button>
                <div style={{ flex: 1, fontSize: 13 }}>
                  <div style={{ color: 'var(--ar-text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em' }}>{row.kind}</div>
                  <div>{row.text}</div>
                </div>
              </div>
              {m?.mark === 'wrong' ? (
                <input
                  value={m.correction || ''}
                  onChange={(e) => setCorrection(row, e.target.value)}
                  placeholder="What's actually true?"
                  style={{ width: '100%', marginTop: 8, background: '#000', border: '1px solid var(--ar-border)', borderRadius: 8, color: '#fff', padding: '8px 10px', boxSizing: 'border-box' }}
                />
              ) : null}
            </div>
          );
        })}
        {!rows.length ? <p style={{ color: 'var(--ar-text-muted)', margin: 0 }}>No findings to mark.</p> : null}
      </div>
    </div>
  );
}

const REEDIT_STATUS = { fixed: 'fixed', largely_fixed: 'largely fixed', partly: 'partly', not_yet: 'not yet' };

function dayLabel(d) {
  return d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
}

function CompareImg({ src, cap }) {
  return (
    <div>
      {src
        ? <img src={src} alt={cap} style={{ width: '100%', aspectRatio: '3/2', objectFit: 'contain', background: '#000', borderRadius: 8, display: 'block' }} />
        : <div style={{ aspectRatio: '3/2', background: '#1f2937', borderRadius: 8 }} />}
      <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '6px 0 0' }}>{cap}</p>
    </div>
  );
}

function ReeditCompareCard({ parent, photo, afterDate, c }) {
  const cmp = c && c.comparison;
  if (!parent && !cmp) return null;
  const status = cmp ? (REEDIT_STATUS[cmp.parent_issue_status] || cmp.parent_issue_status) : '';
  return (
    <div style={CARD}>
      <h2 style={H2}>Re-edit — before / after</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <CompareImg src={parent?.image} cap={`Before · ${dayLabel(parent?.created_at)}`} />
        <CompareImg src={photo} cap={`Re-edit · ${dayLabel(afterDate)}`} />
      </div>
      {cmp ? (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          <p style={{ margin: '0 0 6px', color: 'var(--ar-text-muted)' }}>
            First main issue: <i>{cmp.parent_issue_summary}</i> — <b style={{ color: 'var(--ar-orange)' }}>{status}</b> · Edits tried {cmp.edits_tried} of {cmp.edits_total}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div><strong style={{ color: '#22c55e' }}>Improved</strong><ul style={{ margin: '4px 0 0 16px', padding: 0 }}>{asArray(cmp.improved).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
            <div><strong style={{ color: '#f59e0b' }}>Still holding</strong><ul style={{ margin: '4px 0 0 16px', padding: 0 }}>{asArray(cmp.still_holding).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
            <div><strong style={{ color: 'var(--ar-orange)' }}>Next step</strong><p style={{ margin: '4px 0 0' }}>{cmp.next_step}</p></div>
          </div>
        </div>
      ) : null}
      {parent ? <p style={{ margin: '10px 0 0', fontSize: 13 }}><Link href={`/academy/admin/critiques/${parent.id}`}>Open first version →</Link></p> : null}
    </div>
  );
}

function verdictLabel(verdict) {
  if (verdict === 'match') return 'Match';
  if (verdict === 'partial') return 'Partial';
  if (verdict === 'miss') return 'Miss';
  return verdict || 'Not reviewed';
}

function RerunCard({ replaces, replacedBy }) {
  if (!replaces && !replacedBy) return null;
  return (
    <div style={CARD}>
      <h2 style={H2}>Test re-run</h2>
      {replaces ? (
        <p style={{ margin: '0 0 8px' }}>
          Re-run of <Link href={`/academy/admin/critiques/${replaces.id}`}>{replaces.title || replaces.id}</Link>
          {' '}from {ukDateTime(replaces.created_at)}.
        </p>
      ) : null}
      {replaces?.verdict ? (
        <p style={{ margin: '0 0 8px', color: 'var(--ar-text-muted)' }}>
          Original verdict: <strong style={{ color: 'var(--ar-text)' }}>{verdictLabel(replaces.verdict.verdict)}</strong>
        </p>
      ) : null}
      {replacedBy ? (
        <p style={{ margin: 0, color: 'var(--ar-text-muted)' }}>
          Latest replacement: <Link href={`/academy/admin/critiques/${replacedBy.id}`}>{replacedBy.title || replacedBy.id}</Link>
          {' '}({ukDateTime(replacedBy.created_at)}{replacedBy.verdict ? ` · ${verdictLabel(replacedBy.verdict.verdict)}` : ''})
        </p>
      ) : null}
    </div>
  );
}

function ReviewPanel({ verdict, setVerdict, missed, setMissed, gaps, setGaps, onSave, busy }) {
  const seg = { border: '1px solid var(--ar-border)', borderRadius: 8, padding: '6px 14px', fontWeight: 700, cursor: 'pointer', background: 'transparent', color: 'var(--ar-text)' };
  const segOn = { ...seg, background: 'var(--ar-orange)', color: '#111', borderColor: 'var(--ar-orange)' };
  return (
    <div style={CARD}>
      <h2 style={H2}>Your review</h2>
      <div style={{ display: 'flex', gap: 8, margin: '6px 0 10px' }}>
        {['match', 'partial', 'miss'].map((v) => (
          <button key={v} onClick={() => setVerdict(v)} style={verdict === v ? segOn : seg}>{v[0].toUpperCase() + v.slice(1)}</button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>What it missed or got wrong (one point per line)</div>
      <textarea value={missed} onChange={(e) => setMissed(e.target.value)} rows={4} style={{ width: '100%', background: '#0b0f14', border: '1px solid var(--ar-border)', borderRadius: 8, color: 'var(--ar-text)', padding: 8, boxSizing: 'border-box', marginTop: 4 }} />
      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {GAP_TAGS.map((t) => {
          const on = gaps.includes(t);
          return <button key={t} onClick={() => setGaps((g) => on ? g.filter((x) => x !== t) : [...g, t])} style={{ border: `1px solid ${on ? 'var(--ar-orange)' : 'var(--ar-border)'}`, color: on ? 'var(--ar-orange)' : 'var(--ar-text)', background: 'transparent', borderRadius: 999, padding: '3px 10px', fontSize: 12, cursor: 'pointer' }}>{t}</button>;
        })}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="ar-admin-btn" disabled={busy} onClick={() => onSave({ next: true })} style={{ padding: '8px 14px' }}>Save &amp; next</button>
        <button disabled={busy} onClick={() => onSave({ worked: true })} style={OUTLINE}>Save as worked example</button>
      </div>
    </div>
  );
}

export default function AdminCritiqueDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [verdict, setVerdict] = useState('partial');
  const [missed, setMissed] = useState('');
  const [gaps, setGaps] = useState([]);
  const [annotations, setAnnotations] = useState([]);
  const [findingMarks, setFindingMarks] = useState([]);
  const [busy, setBusy] = useState(false);
  const toReview = useReviewList();
  const session = typeof window !== 'undefined' ? getAdminSession() : null;

  useEffect(() => {
    if (router.isReady && router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  async function load() {
    if (!id) return;
    const res = await adminFetch(`/api/admin/critiques/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) return setError('Not an admin');
    if (!res.ok) return setError(data.error || 'Failed');
    setDetail(data);
    setVerdict(data.review?.verdict || 'partial');
    setMissed(data.review?.missed_notes || '');
    setGaps(asArray(data.review?.gap_tags));
    setAnnotations(normalizeAnnotations(data.review?.annotations));
    setFindingMarks(asArray(data.review?.finding_marks));
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);

  async function onSave({ worked = false, next = false } = {}) {
    setBusy(true);
    const res = await adminFetch(`/api/admin/critiques/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        verdict,
        missed_notes: missed,
        gap_tags: gaps,
        annotations,
        finding_marks: findingMarks,
        is_worked_example: worked || !!detail?.review?.is_worked_example
      })
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || 'Save failed');
    if (next) {
      const nxt = toReview.find((i) => i.id !== id);
      if (nxt) return router.push(`/academy/admin/critiques/${nxt.id}`);
      return router.push('/academy/admin/critiques');
    }
    return load();
  }

  const critique = detail?.critique || {};
  const c = critique.critique || {};
  const fb = useMemo(() => feedbackMeta(critique.member_feedback), [critique.member_feedback]);
  const photo = detail?.images?.display || detail?.images?.working || detail?.images?.thumb || null;
  const findingRows = useMemo(() => {
    const rows = [];
    if (c.step4?.body) rows.push({ kind: 'diagnosis', index: 0, text: c.step4.body });
    asArray(c.technique_lines).forEach((f, i) => {
      rows.push({ kind: 'technique', index: i, text: `${f.ok ? '✓' : '!'} ${f.text}${f.detail ? ` — ${f.detail}` : ''}` });
    });
    asArray(c.edits).forEach((e, i) => {
      rows.push({ kind: 'edit', index: i, text: typeof e === 'string' ? e : (e?.text || e?.body || String(e)) });
    });
    return rows;
  }, [c]);

  if (error) {
    return <div className="ar-admin-container"><AdminTabs /><p style={{ color: '#f87171' }}>{error}</p></div>;
  }
  if (!detail) {
    return <div className="ar-admin-container"><AdminTabs /><p>Loading…</p></div>;
  }

  const memberLabel = detail.member?.name || detail.member?.email || critique.member_id;
  const email = detail.member?.email ? ` (${detail.member.email})` : '';
  const version = critique.critique_criteria_versions?.version_label || '—';
  const isReedit = !!critique.parent_critique_id;

  return (
    <div className="ar-admin-container ar-admin-container--wide">
      <AdminTabs />
      <TopBar id={id} toReview={toReview} session={session} />
      <h1 className="ar-admin-title" style={{ marginBottom: 2 }}>{c.title || 'Critique'}</h1>
      <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '2px 0 14px' }}>
        {ukDateTime(critique.created_at)} · {memberLabel}{email} · {routeLabel(critique.route, critique.intention_source)} · {critique.genre || '—'} · {gbp(critique.cost_pence)} · criteria {version}
      </p>
      {Array.isArray(critique.consistency_flags) && critique.consistency_flags.length ? (
        <div style={{ ...CARD, borderColor: '#92400e', marginBottom: 12 }}>
          <h2 style={{ ...H2, color: '#fbbf24' }}>Consistency flags</h2>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {critique.consistency_flags.map((f) => (
              <li key={`${f.feature}:${f.subject || ''}`} style={{ marginBottom: 8 }}>
                <strong>{f.feature}{f.subject ? ` · ${f.subject}` : ''}</strong>
                <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>
                  warn: {(f.warn || []).map((w) => `[${w.section}] ${w.text}`).join(' · ') || '—'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>
                  ok: {(f.ok || []).map((w) => `[${w.section}] ${w.text}`).join(' · ') || '—'}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1fr)', gap: 16 }} className="ar-critique-detail-grid">
        <div>
          <PhotoCard photo={photo} annotations={annotations} setAnnotations={setAnnotations} />
          {isReedit ? <ReeditCompareCard parent={detail.parent} photo={photo} afterDate={critique.created_at} c={c} /> : null}
          <RerunCard replaces={detail.replaces} replacedBy={!isReedit ? detail.replaced_by : null} />
          <div style={CARD}>
            <h2 style={H2}>What the member was told</h2>
            <WhatMemberWasTold critique={critique} c={c} />
            <TechniqueDetails c={c} />
          </div>
        </div>
        <div>
          <div style={CARD}>
            <h2 style={H2}>Member&apos;s feedback</h2>
            {critique.member_feedback
              ? <p style={{ margin: 0 }}><span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: `1px solid ${fb.border}`, color: fb.color }}>{fb.label}</span></p>
              : <p style={{ color: 'var(--ar-text-muted)' }}>No answer yet</p>}
            {critique.member_feedback_note
              ? (
                <div style={{ marginTop: 10 }}>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--ar-text)', background: '#0b0f14', border: '1px solid var(--ar-border)', borderRadius: 8, padding: 10 }}>
                    💬 {critique.member_feedback_note}
                  </p>
                  {critique.member_feedback_at
                    ? <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--ar-text-muted)' }}>{ukDateTime(critique.member_feedback_at)}</p>
                    : null}
                </div>
              ) : null}
          </div>
          <FindingsMarksCard
            rows={findingRows}
            marks={findingMarks}
            setMarks={setFindingMarks}
            onWrongDiagnosis={() => setGaps((g) => (g.includes('Diagnosis wrong') ? g : [...g, 'Diagnosis wrong']))}
          />
          <ReviewPanel
            verdict={verdict} setVerdict={setVerdict}
            missed={missed} setMissed={setMissed}
            gaps={gaps} setGaps={setGaps}
            onSave={onSave} busy={busy}
          />
          {asArray(detail.reedits).length ? (
            <div style={CARD}>
              <h2 style={H2}>Re-edits</h2>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {asArray(detail.reedits).map((r) => (
                  <li key={r.id}><Link href={`/academy/admin/critiques/${r.id}`}>{r.title || r.id}</Link> · {ukDateTime(r.created_at)}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
      <style>{`@media(max-width:1000px){.ar-critique-detail-grid{grid-template-columns:1fr !important}}`}</style>
    </div>
  );
}
