import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ADMIN_TABS } from '../../../lib/photo-critique/admin-tabs';
import { adminFetch } from '../../../lib/photo-critique/client-session';

export default function AdminCritiqueRulesPage() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await adminFetch('/api/admin/critique-rules');
    const json = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('Not an admin');
    if (!res.ok) throw new Error(json.error || 'Failed');
    setData(json);
  }

  useEffect(() => {
    if (router.isReady && router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  async function post(body) {
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/admin/critique-rules', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      await load();
      return json;
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return <div className="ar-admin-container"><p>{error || 'Loading…'}</p></div>;
  }

  const k = data.kpis || {};

  return (
    <div className="ar-admin-container">
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        {ADMIN_TABS.map((t) => (
          <Link key={t.href} href={t.href} style={{ color: t.href.includes('critique-rules') ? 'var(--ar-orange)' : 'var(--ar-muted)' }}>{t.label}</Link>
        ))}
      </div>
      <h1 className="ar-admin-title">Learning & rules</h1>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="ar-admin-kpi-grid">
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Match rate (last 20)</div><div className="ar-admin-kpi-value">{k.match_rate_last_20 ?? '—'}%</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Main diagnosis agreed</div><div className="ar-admin-kpi-value">{k.diagnosis_agreed_pct ?? '—'}%</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Reviewed / waiting</div><div className="ar-admin-kpi-value">{k.reviewed} / {k.waiting}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Live criteria</div><div className="ar-admin-kpi-value">{k.live_version}</div></div>
      </div>

      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">Proposed rule changes</h2>
        <button disabled={busy} onClick={() => post({ action: 'draft_from_corrections' })} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '8px 12px', fontWeight: 700 }}>
          Draft rule changes from recent corrections
        </button>
        {(data.proposals || []).map((p) => (
          <div key={p.id} style={{ borderTop: '1px solid var(--ar-border)', marginTop: 12, paddingTop: 12 }}>
            <strong>{p.section}</strong> · {p.status}
            <pre style={{ whiteSpace: 'pre-wrap', background: '#0b0f14', padding: 10, borderRadius: 8 }}>{p.proposed_text}</pre>
            <p style={{ color: 'var(--ar-muted)' }}>From reviews: {(p.source_review_ids || []).join(', ')}</p>
            <p style={{ color: 'var(--ar-muted)' }}>Would have caught: {(p.would_have_caught || []).join(', ')}</p>
            {p.status === 'pending' ? (
              <div style={{ display: 'flex', gap: 8 }}>
                <button disabled={busy} onClick={() => post({ action: 'approve', id: p.id })}>Approve</button>
                <button disabled={busy} onClick={() => {
                  const text = window.prompt('Edit wording', p.proposed_text);
                  if (text != null) post({ action: 'edit', id: p.id, proposed_text: text });
                }}>Edit wording</button>
                <button disabled={busy} onClick={() => post({ action: 'reject', id: p.id })}>Reject</button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">What it misses most</h2>
        <ul>
          {Object.entries(data.gap_counts || {}).sort((a, b) => b[1] - a[1]).map(([tag, n]) => (
            <li key={tag}>{tag}: {n}</li>
          ))}
          {!Object.keys(data.gap_counts || {}).length ? <li>No gap tags yet.</li> : null}
        </ul>
      </div>

      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">Criteria history</h2>
        <ul>
          {(data.history || []).map((h) => (
            <li key={h.id} style={{ marginBottom: 8 }}>
              {h.version_label} {h.is_live ? '(live)' : ''} · {new Date(h.created_at).toLocaleString()}
              {!h.is_live ? (
                <button style={{ marginLeft: 8 }} disabled={busy} onClick={() => post({ action: 'rollback', id: h.id })}>Rollback</button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">Worked examples</h2>
        <ul>
          {(data.worked_examples || []).map((ex) => (
            <li key={ex.id}>
              <Link href={`/academy/admin/critiques`}>{ex.critique_id}</Link>
              {' '}· {ex.critiques?.genre || '—'} · {ex.verdict}
            </li>
          ))}
          {!data.worked_examples?.length ? <li>None yet.</li> : null}
        </ul>
      </div>
    </div>
  );
}
