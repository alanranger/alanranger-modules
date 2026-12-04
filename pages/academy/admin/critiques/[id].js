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

function PhotoCard({ photo, annotations, setAnnotations }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const current = useRef(null);

  useEffect(() => {
    if (!photo || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      for (const shape of annotations) {
        ctx.strokeStyle = '#E57200';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(shape.x, shape.y, shape.r, 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    img.src = photo;
  }, [photo, annotations]);

  function onDown(e) {
    const rect = canvasRef.current.getBoundingClientRect();
    drawing.current = true;
    current.current = {
      x: (e.clientX - rect.left) * (canvasRef.current.width / rect.width),
      y: (e.clientY - rect.top) * (canvasRef.current.height / rect.height),
      r: 24
    };
  }
  function onUp() {
    if (!drawing.current || !current.current) return;
    drawing.current = false;
    setAnnotations((a) => [...a, current.current]);
    current.current = null;
  }

  return (
    <div style={CARD}>
      <h2 style={H2}>The photo (whole frame)</h2>
      {photo
        ? <canvas ref={canvasRef} onMouseDown={onDown} onMouseUp={onUp} style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', background: '#000', borderRadius: 8, display: 'block', cursor: 'crosshair' }} />
        : <div style={{ aspectRatio: '3/2', background: '#1f2937', borderRadius: 8 }} />}
      <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '8px 0 0' }}>Click on the photo to circle anything the critique missed.</p>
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
    setAnnotations(asArray(data.review?.annotations));
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);

  async function onSave({ worked = false, next = false } = {}) {
    setBusy(true);
    const res = await adminFetch(`/api/admin/critiques/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ verdict, missed_notes: missed, gap_tags: gaps, annotations, is_worked_example: worked || !!detail?.review?.is_worked_example })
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
  const photo = detail?.images?.working || detail?.images?.thumb || null;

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
            <h2 style={H2}>Member's feedback</h2>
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
