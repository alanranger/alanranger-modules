import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ADMIN_TABS } from '../../../lib/photo-critique/admin-tabs';
import { prepareJpeg, putSigned } from '../../../lib/photo-critique/prepare-client';
import { adminFetch, asArray } from '../../../lib/photo-critique/client-session';

const GAP_TAGS = ['Edge control', 'Light', 'Clipping', 'Colour', 'Foreground', 'Geometry', 'Diagnosis wrong'];

export default function AdminCritiquesPage() {
  const router = useRouter();
  const [filter, setFilter] = useState('to_review');
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [verdict, setVerdict] = useState('partial');
  const [missed, setMissed] = useState('');
  const [gaps, setGaps] = useState([]);
  const [marks, setMarks] = useState({});
  const [annotations, setAnnotations] = useState([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const current = useRef(null);

  async function loadList() {
    const res = await adminFetch(`/api/admin/critiques?filter=${filter}`);
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('Not an admin');
    if (!res.ok) throw new Error(data.error || 'Failed');
    setItems(asArray(data.items));
  }

  useEffect(() => {
    if (router.isReady && router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  useEffect(() => { loadList().catch((e) => setError(e.message)); }, [filter]);

  async function openDetail(id) {
    setSelected(id);
    const res = await adminFetch(`/api/admin/critiques/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) return setError('Not an admin');
    if (!res.ok) return setError(data.error || 'Failed');
    setDetail(data);
    setVerdict(data.review?.verdict || 'partial');
    setMissed(data.review?.missed_notes || '');
    setGaps(asArray(data.review?.gap_tags));
    setMarks(data.review?.finding_marks || {});
    setAnnotations(asArray(data.review?.annotations));
  }

  useEffect(() => {
    if (!detail?.images?.working || !canvasRef.current) return;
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
    img.src = detail.images.working;
  }, [detail, annotations]);

  function onCanvasDown(e) {
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = canvasRef.current.width / rect.width;
    const scaleY = canvasRef.current.height / rect.height;
    drawing.current = true;
    current.current = {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      r: 20
    };
  }
  function onCanvasUp() {
    if (!drawing.current || !current.current) return;
    drawing.current = false;
    setAnnotations((a) => [...a, current.current]);
    current.current = null;
  }

  async function saveReview({ worked = false, next = false } = {}) {
    const res = await adminFetch(`/api/admin/critiques/${selected}`, {
      method: 'PATCH',
      body: JSON.stringify({
        verdict,
        missed_notes: missed,
        gap_tags: gaps,
        finding_marks: marks,
        annotations,
        is_worked_example: worked || !!detail?.review?.is_worked_example
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) return setError('Not an admin');
    if (!res.ok) return setError(data.error || 'Save failed');
    await loadList();
    if (next) {
      const nxt = items.find((i) => i.id !== selected && !i.reviewed);
      if (nxt) openDetail(nxt.id);
      else setSelected(null);
    } else {
      openDetail(selected);
    }
  }

  async function uploadBatch(files) {
    if (!files?.length) return;
    setBatchBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/admin/critiques', {
        method: 'POST',
        body: JSON.stringify({ action: 'test_batch', count: files.length, intention: 'Test batch brief', genre: 'Landscape' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(data.error || 'Batch failed');
      const batchItems = asArray(data.items);
      for (let i = 0; i < batchItems.length; i += 1) {
        setBatchProgress(`File ${i + 1} of ${files.length}: preparing`);
        const prepared = await prepareJpeg(files[i]);
        const byKind = Object.fromEntries(asArray(batchItems[i].uploads).map((u) => [u.kind, u]));
        setBatchProgress(`File ${i + 1} of ${files.length}: uploading`);
        await putSigned(byKind.working.signedUrl, prepared.working, byKind.working.token);
        await putSigned(byKind.thumb.signedUrl, prepared.thumb, byKind.thumb.token);
        for (let c = 0; c < 9; c += 1) await putSigned(byKind[`crop_${c}`].signedUrl, prepared.crops[c], byKind[`crop_${c}`].token);
        setBatchProgress(`File ${i + 1} of ${files.length}: critiquing`);
        await adminFetch('/api/photo-critique/run', {
          method: 'POST',
          body: JSON.stringify({ critique_id: batchItems[i].critique_id })
        });
      }
      setBatchProgress('Batch complete');
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBatchBusy(false);
    }
  }

  const findings = detail?.critique?.critique?.technique_lines || [];

  return (
    <div className="ar-admin-container ar-admin-container--wide">
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        {ADMIN_TABS.map((t) => (
          <Link key={t.href} href={t.href} style={{ color: t.href.includes('critiques') && !t.href.includes('rules') ? 'var(--ar-orange)' : 'var(--ar-muted)' }}>{t.label}</Link>
        ))}
      </div>
      <h1 className="ar-admin-title">Critique review</h1>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="ar-admin-card">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          {[['to_review', 'To review'], ['reviewed', 'Reviewed'], ['not_really', "Members' not really"]].map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} style={{ background: filter === k ? 'var(--ar-orange)' : 'transparent', color: filter === k ? '#111' : 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '6px 10px' }}>{label}</button>
          ))}
        </div>
        <label>Upload test batch (JPGs)</label>
        <input type="file" accept=".jpg,.jpeg,image/jpeg" multiple disabled={batchBusy} onChange={(e) => uploadBatch([...e.target.files])} />
        {batchProgress ? <p>{batchProgress}</p> : null}
        <table style={{ width: '100%', marginTop: 16, borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th align="left">Photo</th><th align="left">Source</th><th align="left">Route</th><th align="left">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id} onClick={() => openDetail(it.id)} style={{ cursor: 'pointer', borderTop: '1px solid var(--ar-border)' }}>
                <td>{it.thumb_url ? <img src={it.thumb_url} alt="" width={48} height={48} style={{ objectFit: 'cover', borderRadius: 6 }} /> : '—'}</td>
                <td>{it.source}</td>
                <td>{it.route || '—'}</td>
                <td>{it.reviewed ? `Reviewed (${it.verdict})` : it.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail ? (
        <div className="ar-admin-card">
          <h2 className="ar-admin-card-title">Detail</h2>
          <p>Criteria {detail.critique?.critique_criteria_versions?.version_label || '—'} · Model {detail.critique?.model || '—'} · Cost {detail.critique?.cost_pence ?? '—'}p</p>
          <p>Brief: {detail.critique?.intention || '(none)'}</p>
          <canvas
            ref={canvasRef}
            style={{ maxWidth: '100%', border: '1px solid var(--ar-border)', borderRadius: 8 }}
            onMouseDown={onCanvasDown}
            onMouseUp={onCanvasUp}
          />
          <p style={{ color: 'var(--ar-muted)' }}>Click to circle what it missed.</p>
          <h3>AI findings</h3>
          <ul>
            {findings.map((f, i) => (
              <li key={i}>
                <label>
                  <input
                    type="checkbox"
                    checked={marks[i] !== false}
                    onChange={(e) => setMarks((m) => ({ ...m, [i]: e.target.checked }))}
                  />{' '}
                  {f.ok ? '✓' : '!'} {f.text}
                </label>
                {f.detail ? (
                  <details open style={{ marginLeft: 24, color: 'var(--ar-muted)', fontSize: 13 }}>
                    <summary>Show the measurements</summary>
                    <p style={{ margin: '4px 0 8px' }}>{f.detail}</p>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
          {(() => {
            const c = detail?.critique?.critique || {};
            const bits = [c.step2?.detail, c.step4?.detail].filter(Boolean);
            if (!bits.length) return null;
            return (
              <details open style={{ marginTop: 12, color: 'var(--ar-muted)' }}>
                <summary>Step measurement details</summary>
                <ul>
                  {c.step2?.detail ? <li><strong>Step 2:</strong> {c.step2.detail}</li> : null}
                  {c.step4?.detail ? <li><strong>Step 4:</strong> {c.step4.detail}</li> : null}
                </ul>
              </details>
            );
          })()}
          <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
            {['match', 'partial', 'miss'].map((v) => (
              <button key={v} onClick={() => setVerdict(v)} style={{ background: verdict === v ? 'var(--ar-orange)' : 'transparent', color: verdict === v ? '#111' : 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '6px 10px' }}>{v}</button>
            ))}
          </div>
          <label>What it missed or got wrong (one point per line)</label>
          <textarea value={missed} onChange={(e) => setMissed(e.target.value)} rows={5} style={{ width: '100%', background: '#0b0f14', color: '#fff', border: '1px solid var(--ar-border)', borderRadius: 8, padding: 10 }} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {GAP_TAGS.map((t) => (
              <label key={t}><input type="checkbox" checked={gaps.includes(t)} onChange={(e) => setGaps((g) => e.target.checked ? [...g, t] : g.filter((x) => x !== t))} /> {t}</label>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button onClick={() => saveReview({ next: true })} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '8px 12px', fontWeight: 700 }}>Save & next</button>
            <button onClick={() => saveReview({ worked: true })} style={{ background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '8px 12px' }}>Save as worked example</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
