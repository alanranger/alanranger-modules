import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../../components/admin/AdminTabs';
import { adminFetch } from '../../../../lib/photo-critique/client-session';
import { gbp } from '../../../../lib/photo-critique/critique-ui';
import { prepareAndSubmitRulesTest } from '../../../../lib/photo-critique/rules-test-client';

function BangBlock({ title, points }) {
  const list = points || [];
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 12 }}>{title}</div>
      {list.length
        ? list.map((p, i) => (
          <div key={i} style={{ fontSize: 12 }}>! {p.label ? `${p.label}: ` : ''}{p.text}</div>
        ))
        : <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>None</div>}
    </div>
  );
}

function PairRow({ pair }) {
  const o = pair.original || {};
  const r = pair.retest || {};
  return (
    <tr data-testid="rules-test-pair">
      <td style={{ verticalAlign: 'top' }}>
        <Link href={`/academy/admin/critiques/${pair.original_critique_id}`}>{String(pair.original_critique_id || '').slice(0, 8)}…</Link>
        <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>
          Verdict: {o.admin_verdict || '—'}
        </div>
        {o.comments ? <div style={{ fontSize: 12 }}>Comment: {o.comments}</div> : null}
        {(o.finding_marks || []).length
          ? <div style={{ fontSize: 12 }}>Marks: {(o.finding_marks || []).map((m) => m.mark || m).join(', ')}</div>
          : null}
        <div style={{ fontWeight: 700, marginTop: 6 }}>{o.main_issue || '—'}</div>
        <BangBlock title="SEE !" points={o.bang_points?.see} />
        <BangBlock title="Feel !" points={o.bang_points?.feel} />
        <BangBlock title="Technique !" points={o.bang_points?.technique} />
        <div style={{ marginTop: 8, fontSize: 12 }}>
          {(o.edits || []).map((e, i) => <div key={i}>{e}</div>)}
        </div>
      </td>
      <td style={{ verticalAlign: 'top' }}>
        <Link href={`/academy/admin/critiques/${pair.retest_critique_id}`}>{String(pair.retest_critique_id || '').slice(0, 8)}…</Link>
        <div style={{ fontSize: 12, color: pair.retest_status === 'failed' ? '#f87171' : 'var(--ar-text-muted)' }}>
          {pair.retest_status}
        </div>
        <div style={{ fontWeight: 700, marginTop: 6 }}>{r.main_issue || '—'}</div>
        <div style={{ fontSize: 12 }}>{gbp(r.cost_pence)}</div>
        <BangBlock title="SEE !" points={r.bang_points?.see} />
        <BangBlock title="Feel !" points={r.bang_points?.feel} />
        <BangBlock title="Technique !" points={r.bang_points?.technique} />
        <div style={{ marginTop: 8, fontSize: 12 }}>
          {(r.edits || []).map((e, i) => <div key={i}>{e}</div>)}
        </div>
      </td>
      <td style={{ verticalAlign: 'top', fontSize: 12 }}>
        <div>See {o.stage_verdicts?.see || '—'} → {r.stage_verdicts?.see || '—'}</div>
        <div>Feel {o.stage_verdicts?.feel || '—'} → {r.stage_verdicts?.feel || '—'}</div>
        <div>Tech {o.stage_verdicts?.technique || '—'} → {r.stage_verdicts?.technique || '—'}</div>
      </td>
    </tr>
  );
}

export default function RulesTestComparePage() {
  const router = useRouter();
  const batchId = typeof router.query.batch_id === 'string' ? router.query.batch_id : '';
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');
  const [polling, setPolling] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeMsg, setResumeMsg] = useState('');

  const load = useCallback(async () => {
    if (!batchId) return;
    const res = await adminFetch(`/api/admin/critique-rules?view=test_export&batch_id=${encodeURIComponent(batchId)}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Failed to load compare');
    setPayload(json);
    return json;
  }, [batchId]);

  useEffect(() => {
    if (!router.isReady || !batchId) return;
    load().catch((e) => setError(e.message));
  }, [router.isReady, batchId, load]);

  useEffect(() => {
    if (!batchId || !payload?.run) return undefined;
    if (payload.run.state === 'complete' || payload.run.state === 'failed') return undefined;
    setPolling(true);
    const t = setInterval(() => {
      load().catch(() => {});
      adminFetch('/api/admin/critiques', {
        method: 'POST',
        body: JSON.stringify({ action: 'poll_batches' })
      }).catch(() => {});
    }, 15000);
    return () => { clearInterval(t); setPolling(false); };
  }, [batchId, payload?.run?.state, load]);

  const run = payload?.run;
  const stuckUploading = (payload?.pairs || []).some((p) => p.retest_status === 'uploading');

  async function resumeSubmit() {
    if (!batchId) return;
    setResumeBusy(true);
    setResumeMsg('');
    setError('');
    try {
      const uploading = payload?.queued ?? run?.queued ?? 1;
      const enq = await prepareAndSubmitRulesTest(adminFetch, batchId, uploading, ({ label }) => {
        setResumeMsg(label);
      });
      setResumeMsg(`Submitted ${enq.queued || 0} (batch ${enq.provider_id || '—'})`);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setResumeBusy(false);
    }
  }

  async function downloadJson() {
    const res = await adminFetch(`/api/admin/critique-rules?view=test_export&batch_id=${encodeURIComponent(batchId)}`);
    const json = await res.json();
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rules-test-${batchId.slice(0, 8)}.json`;
    a.click();
  }

  return (
    <div className="ar-admin-container">
      <AdminTabs />
      <h1 className="ar-admin-title">Rules test compare</h1>
      <p style={{ color: 'var(--ar-text-muted)' }}>
        <Link href="/academy/admin/critique-rules">← Learning & rules</Link>
        {batchId ? ` · batch ${batchId}` : ''}
      </p>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}
      {!payload ? <p>Loading…</p> : (
        <>
          <div className="ar-admin-kpi-grid">
            <div className="ar-admin-kpi-tile">
              <div className="ar-admin-kpi-label">Run status</div>
              <div className="ar-admin-kpi-value" data-testid="rules-test-status">{run?.state || '—'}{polling ? ' · polling' : ''}</div>
            </div>
            <div className="ar-admin-kpi-tile">
              <div className="ar-admin-kpi-label">Done / total</div>
              <div className="ar-admin-kpi-value">{run?.done ?? 0} / {run?.total ?? 0}</div>
            </div>
            <div className="ar-admin-kpi-tile">
              <div className="ar-admin-kpi-label">Cost incl. VAT</div>
              <div className="ar-admin-kpi-value" data-testid="rules-test-cost">£{Number(run?.cost_gbp_incl_vat || 0).toFixed(3)}</div>
            </div>
          </div>
          {run?.state !== 'complete' && run?.total ? (
            <div style={{ marginBottom: 16 }}>
              <div style={{ height: 8, background: '#1a2332', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.round(((run.done || 0) / run.total) * 100)}%`,
                  height: '100%',
                  background: 'var(--ar-orange)'
                }} />
              </div>
              <p style={{ fontSize: 13, color: 'var(--ar-text-muted)' }}>
                {run.queued ? `${run.queued} queued · ` : ''}{run.failed ? `${run.failed} failed · ` : ''}
                {polling ? 'Batch in progress — page refreshes every 15s' : 'Waiting on provider'}
              </p>
            </div>
          ) : null}
          {stuckUploading ? (
            <div style={{ marginBottom: 12 }}>
              <button
                type="button"
                disabled={resumeBusy}
                data-testid="rules-test-resume"
                onClick={resumeSubmit}
                style={{
                  background: 'var(--ar-orange)', color: '#111', border: 0, borderRadius: 8,
                  padding: '7px 14px', fontWeight: 700, marginBottom: 12
                }}
              >
                {resumeBusy ? 'Submitting…' : 'Submit stuck photos'}
              </button>
              {resumeMsg ? <p style={{ fontSize: 13, color: 'var(--ar-text-muted)' }}>{resumeMsg}</p> : null}
            </div>
          ) : null}
          <button
            type="button"
            data-testid="rules-test-export"
            onClick={downloadJson}
            style={{
              background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)',
              borderRadius: 8, padding: '7px 14px', fontWeight: 700, marginBottom: 12
            }}
          >
            Download JSON
          </button>
          <div className="ar-admin-card" data-testid="rules-test-compare">
            <table className="ar-admin-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Original</th>
                  <th>Re-test</th>
                  <th>Stage verdicts</th>
                </tr>
              </thead>
              <tbody>
                {(payload.pairs || []).map((p) => <PairRow key={p.retest_critique_id} pair={p} />)}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
