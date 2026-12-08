import { useRef, useState } from 'react';
import { gbp } from '../../lib/photo-critique/critique-ui';

const inputStyle = {
  background: '#0b0f14', border: '1px solid var(--ar-border)', color: 'var(--ar-text)',
  borderRadius: 6, padding: '4px 8px', fontSize: 13, width: '100%'
};
const SMALL_BTN = {
  padding: '4px 10px', fontSize: 13, fontFamily: 'Arial, Helvetica, sans-serif', fontWeight: 600
};

function rowKey(r) {
  return `${r.file.name}-${r.file.size}-${r.file.lastModified}`;
}

function fileSig(file) {
  return `${file.name}:${file.size}`;
}

/** Test-batch upload form: batch name + per-photo intention / genre / already-edited. */
export function BatchUploadForm({ busy, progress, progressPct, stalled, onQueue }) {
  const [batchName, setBatchName] = useState('');
  const [rows, setRows] = useState([]);
  const [dupNote, setDupNote] = useState('');
  const fileInput = useRef(null);

  function resetPicker() {
    if (fileInput.current) fileInput.current.value = '';
  }
  function onFiles(fileList) {
    const incoming = [...fileList];
    const seen = new Set(rows.map((r) => fileSig(r.file)));
    let skipped = 0;
    const added = [];
    for (const file of incoming) {
      const sig = fileSig(file);
      if (seen.has(sig)) {
        skipped += 1;
        continue;
      }
      seen.add(sig);
      added.push({ file, intention: '', genre: '', edited: false });
    }
    setRows((prev) => [...prev, ...added]);
    setDupNote(skipped ? `${skipped} already in the list` : '');
    resetPicker();
  }
  function patch(i, key, value) {
    setDupNote('');
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  }
  function removeRow(i) {
    setDupNote('');
    setRows((prev) => prev.filter((_, idx) => idx !== i));
  }
  function clearAll() {
    setDupNote('');
    setRows([]);
    resetPicker();
  }

  return (
    <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--ar-border)' }}>
      <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Upload test batch (half-price batch mode)</h3>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <input value={batchName} onChange={(e) => setBatchName(e.target.value)} placeholder="Batch name e.g. Round 1" style={{ ...inputStyle, width: 220 }} />
        <button type="button" className="ar-admin-btn" style={SMALL_BTN} disabled={busy} onClick={() => fileInput.current?.click()}>Choose files</button>
        <input
          ref={fileInput}
          type="file"
          accept=".jpg,.jpeg,image/jpeg"
          multiple
          disabled={busy}
          data-testid="batch-files"
          onChange={(e) => onFiles(e.target.files)}
          style={{ display: 'none' }}
        />
        <button type="button" className="ar-admin-btn" style={SMALL_BTN} disabled={busy || !rows.length} onClick={clearAll}>Clear all</button>
      </div>
      {dupNote ? (
        <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '0 0 8px' }}>{dupNote}</p>
      ) : null}
      {rows.length ? (
        <table className="ar-admin-table" style={{ width: '100%', marginBottom: 8 }}>
          <thead>
            <tr>
              <th>File</th>
              <th>Intention (blank → Route B, first suggestion auto-picked)</th>
              <th>Genre (optional)</th>
              <th>Already edited?</th>
              <th>Remove</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={rowKey(r)}>
                <td style={{ fontSize: 12 }}>{r.file.name}</td>
                <td><input value={r.intention} onChange={(e) => patch(i, 'intention', e.target.value)} placeholder="(blank = suggested)" style={inputStyle} /></td>
                <td><input value={r.genre} onChange={(e) => patch(i, 'genre', e.target.value)} placeholder="(auto-detect)" style={{ ...inputStyle, width: 130 }} /></td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" checked={r.edited} onChange={(e) => patch(i, 'edited', e.target.checked)} /></td>
                <td style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                  <button type="button" className="ar-admin-btn" style={SMALL_BTN} disabled={busy} onClick={() => removeRow(i)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <button onClick={() => rows.length && onQueue(batchName.trim(), rows)} disabled={busy || !rows.length} className="ar-admin-btn">
        {busy ? 'Working…' : `Upload & queue ${rows.length || ''} photo(s)`}
      </button>
      {progress ? (
        <div style={{ marginTop: 8 }}>
          <p style={{ fontSize: 13, margin: '0 0 6px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>{progress}</span>
            {busy ? (
              <span style={{ fontSize: 11, fontWeight: 700, color: stalled ? '#f59e0b' : '#4ade80' }}>
                {stalled ? 'Stalled — still waiting on server' : 'Working…'}
              </span>
            ) : null}
          </p>
          {progressPct != null ? (
            <div style={{ height: 6, borderRadius: 999, background: '#1f2937', overflow: 'hidden', maxWidth: 360 }}>
              <div style={{ width: `${Math.min(100, Math.max(0, progressPct))}%`, height: '100%', background: stalled ? '#f59e0b' : 'var(--ar-orange)', transition: 'width 0.3s ease' }} />
            </div>
          ) : null}
        </div>
      ) : null}
      <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '6px 0 0' }}>
        Test batches run via Anthropic Message Batches (~50% price) and are tagged TEST. Results arrive within the hour; each photo shows &ldquo;Queued in batch…&rdquo; until done.
      </p>
    </div>
  );
}

/** Summary card shown when the list is filtered to a single batch. */
export function BatchSummaryCard({ summary, onRerun, onPoll, busy }) {
  if (!summary) return null;
  const misses = summary.partial + summary.miss;
  return (
    <div className="ar-admin-card" style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <strong>Batch: {summary.label}</strong>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onPoll} disabled={busy} className="ar-admin-btn" style={{ padding: '4px 10px', fontSize: 13 }}>Check status</button>
          <button onClick={() => onRerun(summary.batch_id)} disabled={busy || !misses} className="ar-admin-btn" style={{ padding: '4px 10px', fontSize: 13 }}>Re-run misses ({misses})</button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 8, fontSize: 13 }}>
        <span>{summary.done} done · {summary.queued} queued · {summary.failed} failed (of {summary.total})</span>
        <span>Cost {gbp(summary.cost_pence)} · avg {gbp(summary.avg_pence)}</span>
        <span>Match {summary.match} ({summary.match_pct}%) · Partial {summary.partial} ({summary.partial_pct}%) · Miss {summary.miss} ({summary.miss_pct}%)</span>
      </div>
    </div>
  );
}
