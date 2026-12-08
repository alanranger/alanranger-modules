import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../components/admin/AdminTabs';
import { adminFetch } from '../../../lib/photo-critique/client-session';

export default function AdminCritiqueRulesPage() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draftNote, setDraftNote] = useState('');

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
  const MIN_REVIEWS = 5;
  const enoughReviews = (k.reviewed || 0) >= MIN_REVIEWS;
  const rateLabel = (pct) => (enoughReviews && pct != null ? `${pct}%` : 'Needs 5 reviews');

  function proposalStatusLabel(p) {
    if (p.status !== 'approved') return p.status;
    if (p.criteria_version_id == null) return 'approved';
    return p.criteria_version_is_live ? 'approved · live' : 'approved · draft (test before live)';
  }

  return (
    <div className="ar-admin-container">
      <AdminTabs />
      <h1 className="ar-admin-title">Learning & rules</h1>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="ar-admin-kpi-grid">
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Match rate (last 20)</div><div className="ar-admin-kpi-value">{rateLabel(k.match_rate_last_20)}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Main diagnosis agreed</div><div className="ar-admin-kpi-value">{rateLabel(k.diagnosis_agreed_pct)}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Reviewed / waiting</div><div className="ar-admin-kpi-value">{k.reviewed} / {k.waiting}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Live criteria</div><div className="ar-admin-kpi-value">{k.live_version}</div></div>
      </div>

      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">Proposed rule changes</h2>
        <button
          disabled={busy}
          onClick={async () => {
            const json = await post({ action: 'draft_from_corrections' });
            if (!json) return;
            const pence = Number(json.draft_cost_pence) || 0;
            const imgs = Number(json.images_sent) || 0;
            setDraftNote(
              imgs
                ? `Draft used ${imgs} circle crop image(s). Added cost ~£${(pence / 100).toFixed(3)} (was £0.00 text-only).`
                : 'Draft was text-only (no circle crops / no vision call). Added cost £0.00.'
            );
          }}
          style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '8px 12px', fontWeight: 700 }}
        >
          Draft rule changes from recent corrections
        </button>
        {draftNote ? <p style={{ color: 'var(--ar-text-muted)', fontSize: 13 }}>{draftNote}</p> : null}
        {(data.proposals || []).map((p) => {
          const sources = (p.source_review_ids || []).filter(Boolean);
          const caught = (p.would_have_caught || []).filter(Boolean);
          const primaryBtn = { background: 'var(--ar-orange)', color: '#111', border: 0, borderRadius: 8, padding: '7px 14px', fontWeight: 700, cursor: 'pointer' };
          const outlineBtn = { background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '7px 14px', fontWeight: 600, cursor: 'pointer' };
          return (
            <div key={p.id} style={{ borderTop: '1px solid var(--ar-border)', marginTop: 12, paddingTop: 12 }}>
              <strong>{p.section}</strong>
              {' · '}
              <span style={p.status === 'approved' && p.criteria_version_id && !p.criteria_version_is_live ? { fontWeight: 700, color: 'var(--ar-text-muted)' } : undefined}>
                {proposalStatusLabel(p)}
              </span>
              <pre style={{ whiteSpace: 'pre-wrap', background: '#0b0f14', padding: 10, borderRadius: 8 }}>{p.proposed_text}</pre>
              {sources.length
                ? <p style={{ color: 'var(--ar-text-muted)' }}>From reviews: {sources.join(', ')}</p>
                : <p style={{ color: 'var(--ar-text-muted)' }}>Added by Alan</p>}
              {caught.length ? <p style={{ color: 'var(--ar-text-muted)' }}>Would have caught: {caught.join(', ')}</p> : null}
              {p.status === 'pending' ? (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button disabled={busy} onClick={() => post({ action: 'approve', id: p.id })} style={primaryBtn}>Approve</button>
                  <button disabled={busy} onClick={() => {
                    const text = window.prompt('Edit wording', p.proposed_text);
                    if (text != null) post({ action: 'edit', id: p.id, proposed_text: text });
                  }} style={outlineBtn}>Edit wording</button>
                  <button disabled={busy} onClick={() => post({ action: 'reject', id: p.id })} style={outlineBtn}>Reject</button>
                </div>
              ) : null}
            </div>
          );
        })}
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
        <h2 className="ar-admin-card-title">Draft criteria (test before live)</h2>
        <p style={{ color: 'var(--ar-text-muted)', fontSize: 13 }}>
          Drafts never affect members. Run a rules test batch, compare results, then Make live.
        </p>
        <button
          disabled={busy}
          onClick={async () => {
            const label = window.prompt('Draft version label (e.g. v3.6)', 'v3.6-draft');
            if (!label) return;
            await post({ action: 'create_draft', version_label: label.trim() });
          }}
          style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '8px 12px', fontWeight: 700, marginBottom: 12 }}
        >
          New draft from live text
        </button>
        {(data.drafts || []).length ? null : <p>No drafts yet — approving a proposal creates a draft.</p>}
        {(data.drafts || []).map((d) => (
          <div key={d.id} data-testid="rules-draft-row" style={{ borderTop: '1px solid var(--ar-border)', marginTop: 12, paddingTop: 12 }}>
            <strong>{d.version_label}</strong>
            <span style={{ color: 'var(--ar-text-muted)' }}> · draft · {new Date(d.created_at).toLocaleString()}</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <button
                disabled={busy}
                data-testid="rules-draft-test"
                style={{ background: 'var(--ar-orange)', color: '#111', border: 0, borderRadius: 8, padding: '7px 14px', fontWeight: 700 }}
                onClick={async () => {
                  const raw = window.prompt('Critique ids to re-test (comma-separated UUIDs)', '');
                  if (!raw) return;
                  const critique_ids = raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
                  const json = await post({ action: 'test_draft', criteria_version_id: d.id, critique_ids });
                  if (json?.batch_id) {
                    router.push(`/academy/admin/critique-rules/compare?batch_id=${encodeURIComponent(json.batch_id)}`);
                  }
                }}
              >
                Test
              </button>
              <button
                disabled={busy}
                style={{ background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '7px 14px', fontWeight: 700 }}
                onClick={() => {
                  if (!window.confirm(`Make ${d.version_label} live? Members will use it on the next critique.`)) return;
                  post({ action: 'make_live', id: d.id });
                }}
              >
                Make live
              </button>
              <Link href={`/academy/admin/critiques?batch=any`} style={{ alignSelf: 'center', fontSize: 13 }}>
                Rules test batches → Critiques
              </Link>
            </div>
          </div>
        ))}
      </div>

      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">Criteria history</h2>
        <ul>
          {(data.history || []).map((h) => (
            <li key={h.id} style={{ marginBottom: 8 }}>
              {h.version_label} {h.is_live ? '(live)' : (h.status === 'draft' ? '(draft)' : '')} · {new Date(h.created_at).toLocaleString()}
              {!h.is_live && h.status !== 'draft' ? (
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
