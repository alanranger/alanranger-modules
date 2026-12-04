import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../components/admin/AdminTabs';
import SortableTable from '../../../components/admin/SortableTable';
import { prepareJpeg, putSigned } from '../../../lib/photo-critique/prepare-client';
import { adminFetch, asArray } from '../../../lib/photo-critique/client-session';
import {
  gbp,
  ukDate,
  ukTime,
  intentionTag,
  feedbackMeta,
  verdictMeta,
  monthKeyOf
} from '../../../lib/photo-critique/critique-ui';

const TABS = [['to_review', 'To review'], ['reviewed', 'Reviewed'], ['not_really', "Members' \u201cNot really\u201d"], ['all', 'All']];

function Tag({ meta, children }) {
  return (
    <span style={{
      display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '1px 7px',
      borderRadius: 5, border: `1px solid ${meta.border}`, color: meta.color
    }}>{children || meta.label}</span>
  );
}

function matchesTab(it, tab) {
  if (tab === 'to_review') return !it.reviewed;
  if (tab === 'reviewed') return it.reviewed;
  if (tab === 'not_really') return it.member_feedback === 'not_really';
  return true;
}

function matchesWho(it, who) {
  if (who === 'real') return !it.is_test;
  if (who === 'test') return it.is_test;
  return true;
}

function matchesSearch(it, needle) {
  if (!needle) return true;
  const hay = [it.member_name, it.member_email, it.title, it.intention, it.main_issue, it.member_feedback_note]
    .map((v) => String(v || '').toLowerCase()).join(' ');
  return hay.includes(needle);
}

function applyFilters(items, f) {
  const needle = f.search.trim().toLowerCase();
  return items.filter((it) => matchesTab(it, f.tab)
    && matchesWho(it, f.who)
    && (f.route === 'any' || it.route === f.route)
    && (f.feedback === 'any' || (f.feedback === 'none' ? !it.member_feedback : it.member_feedback === f.feedback))
    && matchesSearch(it, needle));
}

function computeTiles(items) {
  const monthKey = monthKeyOf(new Date().toISOString());
  // Members' feedback is a real-member engagement stat, so tests are excluded.
  const real = items.filter((i) => !i.is_test);
  const toReview = items.filter((i) => !i.reviewed);
  const answered = real.filter((i) => i.member_feedback);
  const notReally = real.filter((i) => i.member_feedback === 'not_really');
  const reviewed = items.filter((i) => i.reviewed);
  const month = items.filter((i) => monthKeyOf(i.created_at) === monthKey);
  const monthPence = month.reduce((s, i) => s + (Number(i.cost_pence) || 0), 0);
  const tests = items.filter((i) => i.is_test);
  return {
    toReview: toReview.length,
    answered: answered.length,
    total: real.length,
    notReally: notReally.length,
    verdicts: reviewed.length,
    match: reviewed.filter((i) => i.verdict === 'match').length,
    partial: reviewed.filter((i) => i.verdict === 'partial').length,
    miss: reviewed.filter((i) => i.verdict === 'miss').length,
    monthCount: month.length,
    monthCost: gbp(monthPence),
    monthAvg: gbp(month.length ? monthPence / month.length : 0),
    tests: tests.length,
    real: items.length - tests.length
  };
}

function Tile({ label, value, sub }) {
  return (
    <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
      <div className="ar-admin-kpi-label">{label}</div>
      <div className="ar-admin-kpi-value">{value}</div>
      <div className="ar-admin-kpi-period">{sub}</div>
    </div>
  );
}

function photoCell(it) {
  return it.thumb_url
    ? <img src={it.thumb_url} alt="" style={{ width: 96, height: 64, objectFit: 'contain', background: '#000', borderRadius: 6, display: 'block' }} />
    : <span style={{ color: 'var(--ar-text-muted)' }}>—</span>;
}

function critiqueCell(it) {
  return (
    <div>
      <div style={{ fontWeight: 700 }}>{it.title || '(untitled)'}</div>
      {it.main_issue ? <span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>Main issue: {it.main_issue}</span> : null}
    </div>
  );
}

function memberCell(it) {
  return (
    <div>
      <div>
        {it.member_name || 'Unknown'}{' '}
        {it.is_test ? <Tag meta={{ color: '#93c5fd', border: '#1e3a8a', label: 'TEST' }} /> : null}
      </div>
      <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>{it.member_email || '—'}</div>
    </div>
  );
}

function intentionCell(it) {
  const snippet = String(it.intention || '').slice(0, 40);
  return (
    <div>
      <Tag meta={{ color: 'var(--ar-text)', border: 'var(--ar-border)' }}>{intentionTag(it.route, it.intention_source)}</Tag>
      {snippet ? <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>&ldquo;{snippet}{it.intention && it.intention.length > 40 ? '…' : ''}&rdquo;</div> : null}
    </div>
  );
}

function feedbackCell(it) {
  const note = String(it.member_feedback_note || '').trim();
  const snippet = note.length > 60 ? `${note.slice(0, 60).trim()}…` : note;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Tag meta={feedbackMeta(it.member_feedback)} />
      {snippet
        ? <span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }} title={note}>💬 {snippet}</span>
        : null}
    </div>
  );
}

function buildColumns() {
  return [
    { key: 'created_at', label: 'Date / time', sortValue: (it) => it.created_at, render: (it) => (<span>{ukDate(it.created_at)}<br /><span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>{ukTime(it.created_at)}</span></span>) },
    { key: 'photo', label: 'Photo', sortValue: () => 0, render: photoCell },
    { key: 'title', label: 'Critique', sortValue: (it) => it.title || '', render: critiqueCell },
    { key: 'member', label: 'Member', sortValue: (it) => it.member_name || it.member_email || '', render: memberCell },
    { key: 'intention', label: 'Intention', sortValue: (it) => intentionTag(it.route, it.intention_source), render: intentionCell },
    { key: 'genre', label: 'Genre', sortValue: (it) => it.genre || '', render: (it) => it.genre || '—' },
    { key: 'cost_pence', label: 'Cost', sortValue: (it) => Number(it.cost_pence) || 0, render: (it) => gbp(it.cost_pence) },
    { key: 'member_feedback', label: 'Member feedback', sortValue: (it) => feedbackMeta(it.member_feedback).label, render: feedbackCell },
    { key: 'verdict', label: 'Your review', sortValue: (it) => verdictMeta(it.verdict, it.reviewed).label, render: (it) => <Tag meta={verdictMeta(it.verdict, it.reviewed)} /> },
    { key: 'review', label: '', sortValue: () => 0, render: (it) => (<Link href={`/academy/admin/critiques/${it.id}`} className="ar-admin-btn" style={{ padding: '6px 12px', fontSize: 13 }}>Review</Link>) }
  ];
}

export default function AdminCritiquesPage() {
  const router = useRouter();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('to_review');
  const [search, setSearch] = useState('');
  const [who, setWho] = useState('everyone');
  const [route, setRoute] = useState('any');
  const [feedback, setFeedback] = useState('any');
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');

  async function loadList() {
    const res = await adminFetch('/api/admin/critiques');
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

  useEffect(() => { loadList().catch((e) => setError(e.message)); }, []);

  const tiles = useMemo(() => computeTiles(items), [items]);
  const filtered = useMemo(
    () => applyFilters(items, { tab, search, who, route, feedback }),
    [items, tab, search, who, route, feedback]
  );
  const columns = useMemo(() => buildColumns(), []);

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

  const selectStyle = { background: '#0b0f14', border: '1px solid var(--ar-border)', color: 'var(--ar-text)', borderRadius: 8, padding: '6px 10px', fontSize: 13 };

  return (
    <div className="ar-admin-container ar-admin-container--wide">
      <AdminTabs />
      <h1 className="ar-admin-title">Critique review</h1>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="ar-admin-kpi-grid">
        <Tile label="To review" value={tiles.toReview} sub="Not yet reviewed by you" />
        <Tile label="Members' feedback" value={`${tiles.answered} / ${tiles.total}`} sub={`answered · ${tiles.notReally} "Not really"`} />
        <Tile label="Your verdicts" value={tiles.verdicts} sub={`${tiles.match} match / ${tiles.partial} partly / ${tiles.miss} miss`} />
        <Tile label="This month" value={tiles.monthCost} sub={`${tiles.monthCount} critiques · avg ${tiles.monthAvg}`} />
        <Tile label="Test vs real" value={`${tiles.tests} / ${tiles.real}`} sub="tests (admin + test accounts) / real members" />
      </div>

      <div className="ar-admin-card">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} style={{ background: tab === k ? 'var(--ar-orange)' : 'transparent', color: tab === k ? '#111' : 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '5px 10px', fontWeight: tab === k ? 700 : 500 }}>{label}</button>
          ))}
          <span style={{ flex: 1 }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search member, title or intention" style={{ ...selectStyle, width: 260 }} />
          <select value={who} onChange={(e) => setWho(e.target.value)} style={selectStyle}>
            <option value="everyone">Everyone</option>
            <option value="real">Real members only</option>
            <option value="test">Tests (admin + test accounts)</option>
          </select>
          <select value={route} onChange={(e) => setRoute(e.target.value)} style={selectStyle}>
            <option value="any">Any route</option>
            <option value="A">Route A (own intention)</option>
            <option value="B">Route B (suggested)</option>
          </select>
          <select value={feedback} onChange={(e) => setFeedback(e.target.value)} style={selectStyle}>
            <option value="any">Any feedback</option>
            <option value="yes">Yes</option>
            <option value="partly">Partly</option>
            <option value="not_really">Not really</option>
            <option value="none">No answer</option>
          </select>
        </div>

        <SortableTable
          columns={columns}
          rows={filtered}
          rowKey={(it) => it.id}
          defaultSort="created_at"
          defaultDir="desc"
          className="ar-admin-table"
          wrapperStyle={{ overflowX: 'auto' }}
          onRowClick={(it) => router.push(`/academy/admin/critiques/${it.id}`)}
          emptyMessage="No critiques match these filters."
        />

        <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--ar-border)' }}>
          <label style={{ fontSize: 13, color: 'var(--ar-text-muted)' }}>Upload test batch (JPGs)</label>
          <div><input type="file" accept=".jpg,.jpeg,image/jpeg" multiple disabled={batchBusy} onChange={(e) => uploadBatch([...e.target.files])} /></div>
          {batchProgress ? <p style={{ fontSize: 13 }}>{batchProgress}</p> : null}
          <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '6px 0 0' }}>Tests are tagged TEST and can be hidden with the &ldquo;Real members only&rdquo; filter.</p>
        </div>
      </div>
    </div>
  );
}
