import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../components/admin/AdminTabs';
import { adminFetch } from '../../../lib/photo-critique/client-session';
import { prepareAndSubmitRulesTest } from '../../../lib/photo-critique/rules-test-client';

export default function AdminCritiqueRulesPage() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDraftId, setPickerDraftId] = useState(null);
  const [pickerPartialOnly, setPickerPartialOnly] = useState(false);
  const [pickerItems, setPickerItems] = useState([]);
  const [pickerSelected, setPickerSelected] = useState({});
  const [runProgress, setRunProgress] = useState('');
  const [runPct, setRunPct] = useState(null);
  const [runNote, setRunNote] = useState('');
  const [runStalled, setRunStalled] = useState(false);
  const runBusyRef = useRef(false);
  const runProgressAt = useRef(Date.now());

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

  useEffect(() => {
    const guard = (e) => {
      if (!runBusyRef.current) return;
      e.preventDefault();
      e.returnValue = 'A rules test is still running. Leave anyway?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);

  useEffect(() => {
    if (!busy) {
      setRunStalled(false);
      return undefined;
    }
    const tick = setInterval(() => {
      if (Date.now() - runProgressAt.current > 90000) setRunStalled(true);
    }, 5000);
    return () => clearInterval(tick);
  }, [busy]);

  async function loadPicker(partialOnly) {
    const res = await adminFetch(`/api/admin/critique-rules?view=retest_picker&partial_only=${partialOnly ? '1' : '0'}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Failed to load critiques');
    const items = json.items || [];
    setPickerItems(items);
    const allowed = new Set(items.map((r) => r.critique_id));
    setPickerSelected((prev) => {
      const next = {};
      for (const id of Object.keys(prev)) {
        if (prev[id] && allowed.has(id)) next[id] = true;
      }
      return next;
    });
  }

  async function openPicker(draftId) {
    setPickerDraftId(draftId);
    setPickerOpen(true);
    setError('');
    try {
      await loadPicker(pickerPartialOnly);
    } catch (e) {
      setError(e.message);
      setPickerOpen(false);
    }
  }

  async function runRulesTest(draftId, critique_ids) {
    if (!critique_ids.length) {
      setError('Select at least one critique');
      return;
    }
    setBusy(true);
    runBusyRef.current = true;
    setRunNote('');
    setError('');
    runProgressAt.current = Date.now();
    setRunStalled(false);
    setRunProgress('Cloning selected critiques…');
    setRunPct(0);
    try {
      const startRes = await adminFetch('/api/admin/critique-rules', {
        method: 'POST',
        body: JSON.stringify({
          action: 'test_draft',
          criteria_version_id: draftId,
          critique_ids,
          submit: false
        })
      });
      const started = await startRes.json().catch(() => ({}));
      if (!startRes.ok) throw new Error(started.error || 'Could not start rules test');
      if (!started?.batch_id) return;
      const skipped = started.skipped || [];
      const n = started.count || started.items?.length || 0;
      const skipReasons = [...new Set(skipped.map((s) => s.reason).filter(Boolean))].join('; ');
      const skipBit = skipped.length ? `skipped ${skipped.length}: ${skipReasons}` : 'skipped 0';
      const enq = n
        ? await prepareAndSubmitRulesTest(adminFetch, started.batch_id, n, ({ label, pct }) => {
          runProgressAt.current = Date.now();
          setRunStalled(false);
          setRunProgress(label);
          setRunPct(pct);
        })
        : { queued: 0, provider_id: null };
      const note = `Submitted ${enq.queued || 0} (${skipBit})${enq.provider_id ? ` · ${enq.provider_id}` : ''}`;
      setRunNote(note);
      setRunProgress(note);
      setRunPct(100);
      await new Promise((r) => setTimeout(r, 1500));
      router.push(`/academy/admin/critique-rules/compare?batch_id=${encodeURIComponent(started.batch_id)}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      runBusyRef.current = false;
    }
  }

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
      if (Array.isArray(json.omitted) && json.omitted.length) {
        const lines = json.omitted.map((o) => `${o.section} (${o.reason})`).join('; ');
        setDraftNote(`Left out of this draft: ${lines}`);
      } else if (Array.isArray(json.included) && json.included.length) {
        setDraftNote(`Included approved-not-yet-live: ${json.included.map((x) => x.section).join('; ')}`);
      }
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
    if (p.live_label) return p.live_label;
    if (p.status !== 'approved') return p.status;
    if (p.criteria_version_id == null) return 'approved';
    return p.criteria_version_is_live ? 'approved · live' : 'approved · draft (test before live)';
  }

  async function testApproved(p) {
    let draftId = p.test_draft_id;
    if (!draftId) {
      const json = await post({
        action: 'create_draft',
        version_label: `${k.live_version}+pending`,
        proposal_id: p.id,
        notes: `Test pending: ${p.section}`
      });
      draftId = json && json.version && json.version.id;
    }
    if (!draftId) return;
    await openPicker(draftId);
  }

  return (
    <div className="ar-admin-container">
      <AdminTabs />
      <h1 className="ar-admin-title">Learning & rules</h1>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}
      {runProgress ? (
        <div className="ar-admin-card" style={{ marginBottom: 12 }} data-testid="rules-test-run-progress">
          <p style={{ fontWeight: 700, margin: 0, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>{runProgress}</span>
            {busy ? (
              <span style={{ fontSize: 11, fontWeight: 700, color: runStalled ? '#f59e0b' : '#4ade80' }}>
                {runStalled ? 'Stalled — still waiting on server' : 'Working…'}
              </span>
            ) : null}
          </p>
          {runPct != null ? (
            <div style={{ height: 8, background: '#1a2332', borderRadius: 4, overflow: 'hidden', marginTop: 8 }}>
              <div style={{
                width: `${runPct}%`,
                height: '100%',
                background: runStalled ? '#f59e0b' : 'var(--ar-orange)'
              }} />
            </div>
          ) : null}
        </div>
      ) : null}
      {runNote ? <p style={{ color: 'var(--ar-text-muted)', fontSize: 13 }}>{runNote}</p> : null}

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
              <span style={p.live_state === 'not_live' || p.live_state === 'superseded' ? { fontWeight: 700, color: 'var(--ar-text-muted)' } : undefined}>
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
              {p.live_state === 'not_live' ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    disabled={busy}
                    data-testid="rules-proposal-test"
                    onClick={() => testApproved(p)}
                    style={primaryBtn}
                  >
                    Test
                  </button>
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
                onClick={() => openPicker(d.id)}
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

      {pickerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="rules-test-picker"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 40,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16
          }}
        >
          <div className="ar-admin-card" style={{ maxWidth: 960, width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
            <h2 className="ar-admin-card-title">Choose critiques to re-test</h2>
            <p style={{ color: 'var(--ar-text-muted)', fontSize: 13 }}>Up to 30 reviewed critiques. Draft criteria only — members stay on live rules.</p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 13 }}>
              <input
                type="checkbox"
                data-testid="rules-test-partial-filter"
                checked={pickerPartialOnly}
                onChange={async (e) => {
                  const on = e.target.checked;
                  setPickerPartialOnly(on);
                  try { await loadPicker(on); } catch (err) { setError(err.message); }
                }}
              />
              Partial / Miss only
            </label>
            <table className="ar-admin-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th />
                  <th>Date</th>
                  <th>Thumb</th>
                  <th>Title / issue</th>
                  <th>Genre</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {(pickerItems || []).map((row) => (
                  <tr key={row.critique_id} data-testid={`rules-test-pick-${row.critique_id}`}>
                    <td>
                      <input
                        type="checkbox"
                        checked={!!pickerSelected[row.critique_id]}
                        onChange={(e) => {
                          setPickerSelected((prev) => {
                            const next = { ...prev, [row.critique_id]: e.target.checked };
                            const n = Object.keys(next).filter((k) => next[k]).length;
                            if (n > 30) return prev;
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td style={{ fontSize: 12 }}>{row.reviewed_at ? new Date(row.reviewed_at).toLocaleDateString() : '—'}</td>
                    <td>
                      {row.thumb_url
                        ? <img src={row.thumb_url} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 4 }} />
                        : '—'}
                    </td>
                    <td style={{ fontSize: 12 }}>{row.title}</td>
                    <td style={{ fontSize: 12 }}>{row.genre || '—'}</td>
                    <td style={{ fontSize: 12 }}>{row.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button
                type="button"
                data-testid="rules-test-run"
                disabled={busy}
                style={{ background: 'var(--ar-orange)', color: '#111', border: 0, borderRadius: 8, padding: '7px 14px', fontWeight: 700 }}
                onClick={() => {
                  const critique_ids = Object.keys(pickerSelected).filter((k) => pickerSelected[k]);
                  setPickerOpen(false);
                  runRulesTest(pickerDraftId, critique_ids);
                }}
              >
                Run rules test ({Object.keys(pickerSelected).filter((k) => pickerSelected[k]).length})
              </button>
              <button
                type="button"
                disabled={busy}
                style={{ background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '7px 14px', fontWeight: 600 }}
                onClick={() => setPickerOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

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
