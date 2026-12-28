import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../components/admin/AdminTabs';
import SortableTable from '../../../components/admin/SortableTable';
import { prepareJpeg, putSigned } from '../../../lib/photo-critique/prepare-client';
import { adminFetch, asArray } from '../../../lib/photo-critique/client-session';
import { BatchUploadForm, BatchSummaryCard } from '../../../components/admin/CritiqueBatchControls';
import {
  gbp,
  ukDate,
  ukTime,
  ukDateTime,
  intentionTag,
  feedbackMeta,
  verdictMeta,
  londonMonthKeyOf,
  statusMeta,
  batchFilterValues,
  batchFilterLabel,
  RULES_TESTS_FILTER,
  batchSummary,
  ADMIN_TIPS
} from '../../../lib/photo-critique/critique-ui';
import LoadStatus from '../../../components/admin/LoadStatus';

const PAGE_SIZE = 25;

const TABS = [
  ['to_review', 'To review'],
  ['reviewed', 'Reviewed'],
  ['not_really', "Members' \u201cNot really\u201d"],
  ['failed', 'Failed runs'],
  ['all', 'All']
];

function isFailedItem(it) {
  return it.status === 'failed' || it.status === 'error';
}

function Tag({ meta, children }) {
  return (
    <span style={{
      display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '1px 7px',
      borderRadius: 5, border: `1px solid ${meta.border}`, color: meta.color
    }}>{children || meta.label}</span>
  );
}

function matchesTab(it, tab) {
  if (it.is_rules_test && tab !== 'all') return false;
  if (tab === 'failed') return isFailedItem(it);
  if (isFailedItem(it)) return false;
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

function matchesFeedback(it, feedback) {
  if (feedback === 'any') return true;
  if (feedback === 'none') return !it.member_feedback && !it.point_feedback;
  if (feedback === 'marker') return !!it.point_feedback;
  if (feedback === 'marker_issue') return it.point_feedback_rank === 0;
  return it.member_feedback === feedback;
}

function applyFilters(items, f) {
  const needle = f.search.trim().toLowerCase();
  return items.filter((it) => matchesTab(it, f.tab)
    && matchesWho(it, f.who)
    && (f.route === 'any' || it.route === f.route)
    && (f.batch === 'any'
      || (f.batch === RULES_TESTS_FILTER && it.is_rules_test)
      || it.batch_label === f.batch)
    && matchesFeedback(it, f.feedback)
    && matchesSearch(it, needle));
}

function isPwTestMember(id) {
  return String(id || '').startsWith('pw-');
}

function computeTiles(items) {
  const monthKey = londonMonthKeyOf(new Date().toISOString());
  const live = items.filter((i) => !isFailedItem(i) && !i.is_rules_test && !isPwTestMember(i.member_id));
  // Members' feedback is a real-member engagement stat, so tests are excluded.
  const real = live.filter((i) => !i.is_test);
  const toReview = live.filter((i) => !i.reviewed);
  const answered = real.filter((i) => i.member_feedback);
  const notReally = real.filter((i) => i.member_feedback === 'not_really');
  const reviewed = live.filter((i) => i.reviewed);
  const month = live.filter((i) => londonMonthKeyOf(i.created_at) === monthKey);
  const monthTest = month.filter((i) => i.is_test);
  const monthClient = month.filter((i) => !i.is_test);
  const tests = live.filter((i) => i.is_test);
  const failed = items.filter(isFailedItem);
  const failedPence = failed.reduce((s, i) => s + (Number(i.cost_pence) || 0), 0);
  return {
    toReview: toReview.length,
    answered: answered.length,
    total: real.length,
    notReally: notReally.length,
    verdicts: reviewed.length,
    match: reviewed.filter((i) => i.verdict === 'match').length,
    partial: reviewed.filter((i) => i.verdict === 'partial').length,
    miss: reviewed.filter((i) => i.verdict === 'miss').length,
    monthTestReviews: monthTest.length,
    monthClientReviews: monthClient.length,
    monthTotalReviews: month.length,
    tests: tests.length,
    real: live.length - tests.length,
    failedCount: failed.length,
    failedCost: gbp(failedPence)
  };
}

function Tile({ label, value, sub, loading }) {
  return (
    <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
      <div className="ar-admin-kpi-label">{label}</div>
      <div className="ar-admin-kpi-value">{loading ? '…' : value}</div>
      <div className="ar-admin-kpi-period">{sub}</div>
    </div>
  );
}

const metricSubStyle = {
  fontSize: 10,
  color: 'var(--ar-text-muted)',
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  marginBottom: 2
};

function avgCostLine(reviews, costGbp) {
  const n = Number(reviews) || 0;
  const c = Number(costGbp) || 0;
  if (n <= 0) return 'incl VAT · avg —';
  return `incl VAT · avg £${(c / n).toFixed(2)}`;
}

function FundsTile({ funding, loading }) {
  const left = funding?.display?.remaining_gbp_incl_vat;
  const usd = funding?.display?.remaining_usd;
  const show = !loading && left != null;
  return (
    <Link href="/academy/admin/credits" className="ar-admin-kpi-tile" style={{ textDecoration: 'none', color: 'inherit' }}>
      <div className="ar-admin-kpi-label">Funds left</div>
      <div className="ar-admin-kpi-value" style={{ color: show && left < 0 ? '#ef4444' : undefined }}>
        {show ? `£${Number(left).toFixed(2)}` : '…'}
      </div>
      <div className="ar-admin-kpi-period">{show && usd != null ? `$${Number(usd).toFixed(2)} · Top up on Credits →` : 'Top up on Credits →'}</div>
    </Link>
  );
}

function SplitMetricTile({ label, reviews, costGbp, loading }) {
  const cost = Number(costGbp) || 0;
  return (
    <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
      <div className="ar-admin-kpi-label">{label}</div>
      <div className="ar-admin-kpi-split">
        <div>
          <div style={metricSubStyle}>REVIEWS</div>
          <div className="ar-admin-kpi-value">{loading ? '…' : reviews}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={metricSubStyle}>COST</div>
          <div className="ar-admin-kpi-value">{loading ? '…' : `£${cost.toFixed(2)}`}</div>
        </div>
      </div>
      <div className="ar-admin-kpi-period">{loading ? 'incl VAT · avg —' : avgCostLine(reviews, cost)}</div>
    </div>
  );
}

function photoCell(it) {
  return it.thumb_url
    ? <img src={it.thumb_url} alt="" style={{ width: 96, height: 64, objectFit: 'contain', background: '#000', borderRadius: 6, display: 'block' }} />
    : <span style={{ color: 'var(--ar-text-muted)' }}>—</span>;
}

function critiqueCell(it) {
  const isReedit = !!it.parent_critique_id;
  const isRerun = !!it.replaces_critique_id;
  return (
    <div>
      <div style={{ fontWeight: 700 }}>
        {it.title || '(untitled)'}
        {isReedit ? (
          <Link
            href={`/academy/admin/critiques/${it.parent_critique_id}`}
            onClick={(e) => e.stopPropagation()}
            style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: '1px solid #1e3a8a', color: '#93c5fd' }}
          >
            Re-edit → first version
          </Link>
        ) : null}
        {isRerun ? (
          <Link
            href={`/academy/admin/critiques/${it.replaces_critique_id}`}
            onClick={(e) => e.stopPropagation()}
            style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: '1px solid #4b5563', color: '#d1d5db' }}
          >
            Re-run → previous result
          </Link>
        ) : null}
        {!isReedit && !isRerun && it.latest_replacement_id ? (
          <Link
            href={`/academy/admin/critiques/${it.latest_replacement_id}`}
            onClick={(e) => e.stopPropagation()}
            style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: '1px solid #4b5563', color: '#d1d5db' }}
          >
            Replaced by →
          </Link>
        ) : null}
      </div>
      {it.main_issue ? <span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>Main issue: {it.main_issue}</span> : null}
      {Array.isArray(it.consistency_flags) && it.consistency_flags.length ? (
        <span style={{ fontSize: 11, fontWeight: 700, color: '#fbbf24' }}>
          Consistency: {it.consistency_flags.map((f) => (f.subject ? `${f.feature}:${f.subject}` : f.feature)).join(', ')}
        </span>
      ) : null}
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
      {it.point_feedback ? (
        <span style={{
          display: 'inline-block', font: '700 11px Arial', padding: '2px 8px', borderRadius: 10,
          background: '#1e3a8a', color: '#93c5fd', width: 'fit-content'
        }}>Member feedback</span>
      ) : <Tag meta={feedbackMeta(it.member_feedback)} />}
      {snippet
        ? <span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }} title={note}>💬 {snippet}</span>
        : null}
    </div>
  );
}

function reviewCell(it, onRequeue) {
  const sMeta = it.status && it.status !== 'complete' ? statusMeta(it.status) : null;
  if (sMeta) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
        <Tag meta={sMeta} />
        {it.stuck ? <Tag meta={{ label: 'Stuck', color: '#fca5a5', border: '#7f1d1d' }} /> : null}
        {it.stuck && it.batch_id && onRequeue ? (
          <button
            type="button"
            className="ar-admin-btn"
            style={{ padding: '4px 8px', fontSize: 12 }}
            onClick={(e) => { e.stopPropagation(); onRequeue(it); }}
          >
            Re-queue batch
          </button>
        ) : null}
      </div>
    );
  }
  return <Tag meta={verdictMeta(it.verdict, it.reviewed, it.in_progress)} />;
}

function buildColumns(failedTab, onRequeue) {
  if (failedTab) {
    return [
      { key: 'created_at', label: 'Date / time', sortValue: (it) => it.created_at, render: (it) => (<span>{ukDate(it.created_at)}<br /><span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>{ukTime(it.created_at)}</span></span>) },
      { key: 'photo', label: 'Photo', sortValue: () => 0, render: photoCell },
      { key: 'member', label: 'Member', sortValue: (it) => it.member_name || it.member_email || '', render: memberCell },
      { key: 'intention', label: 'Route · intention', sortValue: (it) => intentionTag(it.route, it.intention_source), render: intentionCell },
      { key: 'error', label: 'Error', sortValue: (it) => it.error_summary || '', render: (it) => <span style={{ color: '#fca5a5', fontSize: 13 }}>{it.error_summary || '—'}</span> },
      { key: 'retries', label: 'Retries', sortValue: (it) => Number(it.retries) || 0, render: (it) => String(it.retries ?? 0) },
      { key: 'cost_pence', label: 'Cost', sortValue: (it) => Number(it.cost_pence) || 0, render: (it) => gbp(it.cost_pence || 0) }
    ];
  }
  return [
    { key: 'created_at', label: 'Date / time', sortValue: (it) => it.created_at, render: (it) => (<span>{ukDate(it.created_at)}<br /><span style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>{ukTime(it.created_at)}</span></span>) },
    { key: 'photo', label: 'Photo', sortValue: () => 0, render: photoCell },
    { key: 'title', label: 'Critique', sortValue: (it) => it.title || '', render: critiqueCell },
    { key: 'member', label: 'Member', sortValue: (it) => it.member_name || it.member_email || '', render: memberCell },
    { key: 'intention', label: 'Intention', sortValue: (it) => intentionTag(it.route, it.intention_source), render: intentionCell },
    { key: 'genre', label: 'Genre', sortValue: (it) => it.genre || '', render: (it) => it.genre || '—' },
    { key: 'cost_pence', label: 'Cost', sortValue: (it) => Number(it.cost_pence) || 0, render: (it) => gbp(it.cost_pence) },
    { key: 'member_feedback', label: 'Member feedback', sortValue: (it) => (Number(it.point_feedback_rank ?? 2) * 1e15) - (Date.parse(it.created_at) || 0), render: feedbackCell },
    { key: 'verdict', label: 'Status / review', sortValue: (it) => verdictMeta(it.verdict, it.reviewed).label, render: (it) => reviewCell(it, onRequeue) },
    { key: 'review', label: '', sortValue: () => 0, render: (it) => (<Link href={`/academy/admin/critiques/${it.id}`} onClick={(e) => e.stopPropagation()} className="ar-admin-btn" style={{ padding: '6px 12px', fontSize: 13 }}>Review</Link>) }
  ];
}

function ModelAnswersPanel({ items, onSwitchOff, busyId, loading }) {
  const [open, setOpen] = useState(false);
  const models = useMemo(
    () => items.filter((i) => i.is_worked_example).sort((a, b) => String(b.reviewed_at || '').localeCompare(String(a.reviewed_at || ''))),
    [items]
  );
  const n = models.length;
  return (
    <div
      data-testid="model-answers-panel"
      style={{
        marginBottom: 14, border: '1px solid var(--ar-border)', borderRadius: 10,
        background: 'var(--ar-card)', fontFamily: 'Arial, Helvetica, sans-serif'
      }}
    >
      <button
        type="button"
        data-testid="model-answers-toggle"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%', textAlign: 'left', background: 'transparent', border: 0,
          color: 'var(--ar-text)', padding: '12px 14px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 700
        }}
      >
        Model answers in use: {loading ? '…' : n}{open ? ' ▾' : ' ▸'}
      </button>
      {open ? (
        <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {n === 0 ? (
            <p data-testid="model-answers-empty" style={{ margin: 0, fontSize: 13, color: 'var(--ar-text-muted)' }}>
              None. Critiques are not using any model answers.
            </p>
          ) : models.map((it) => (
            <div
              key={it.id}
              data-testid={`model-answer-row-${it.id}`}
              style={{
                display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center',
                borderTop: '1px solid var(--ar-border)', paddingTop: 8, fontSize: 13
              }}
            >
              <span style={{ fontWeight: 700, minWidth: 90 }}>{it.genre || '—'}</span>
              <Link href={`/academy/admin/critiques/${it.id}`} style={{ color: '#E57200', fontWeight: 700 }}>
                {it.title || '(untitled)'}
              </Link>
              <span style={{ color: 'var(--ar-text-muted)' }}>{ukDateTime(it.reviewed_at || it.created_at)}</span>
              <button
                type="button"
                data-testid={`model-answer-off-${it.id}`}
                disabled={busyId === it.id}
                title={ADMIN_TIPS.modelSwitchOff}
                onClick={() => onSwitchOff(it.id)}
                style={{
                  marginLeft: 'auto', background: 'transparent', color: 'var(--ar-text)',
                  border: '1px solid var(--ar-border)', borderRadius: 8, padding: '5px 10px',
                  cursor: busyId === it.id ? 'not-allowed' : 'pointer', fontFamily: 'inherit', fontSize: 13
                }}
              >
                Switch off
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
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
  const [batch, setBatch] = useState('any');
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const [batchPct, setBatchPct] = useState(null);
  const [batchStalled, setBatchStalled] = useState(false);
  const batchProgressAt = useRef(0);
  const [monthWho, setMonthWho] = useState(null);
  const [modelBusyId, setModelBusyId] = useState('');
  const [listState, setListState] = useState('loading');
  const [listError, setListError] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [funding, setFunding] = useState(null);
  const loading = listState !== 'ready';

  async function loadList() {
    setListState('loading');
    setListError('');
    try {
      const res = await adminFetch('/api/admin/critiques');
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(data.error || 'Failed');
      setItems(asArray(data.items));
      if (data.month_who) setMonthWho(data.month_who);
      setListState('ready');
    } catch (e) {
      setListError(e.message || 'Failed');
      setListState('error');
    }
  }

  useEffect(() => {
    if (router.isReady && router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  useEffect(() => { loadList(); }, []);
  useEffect(() => {
    adminFetch('/api/photo-critique/admin-credits?funding_only=1')
      .then((r) => r.json())
      .then((j) => { if (j?.funding) setFunding(j.funding); })
      .catch(() => {});
  }, []);
  useEffect(() => { setShown(PAGE_SIZE); }, [tab, search, who, route, feedback, batch]);

  useEffect(() => {
    if (!batchBusy) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = 'A batch prepare/submit is still running. Leave anyway?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [batchBusy]);

  useEffect(() => {
    if (!batchBusy) {
      setBatchStalled(false);
      return undefined;
    }
    const tick = setInterval(() => {
      if (Date.now() - batchProgressAt.current > 90000) setBatchStalled(true);
    }, 5000);
    return () => clearInterval(tick);
  }, [batchBusy]);

  function touchBatchProgress(label, pct) {
    batchProgressAt.current = Date.now();
    setBatchStalled(false);
    setBatchProgress(label);
    setBatchPct(pct != null ? pct : null);
  }

  const tiles = useMemo(() => computeTiles(items), [items]);
  const audienceTiles = useMemo(() => {
    if (monthWho?.tests && monthWho?.clients && monthWho?.total) {
      return {
        testReviews: monthWho.tests.reviews,
        clientReviews: monthWho.clients.reviews,
        totalReviews: monthWho.total.reviews,
        testCost: monthWho.tests.cost_gbp_incl_vat,
        clientCost: monthWho.clients.cost_gbp_incl_vat,
        totalCost: monthWho.total.cost_gbp_incl_vat
      };
    }
    return {
      testReviews: tiles.monthTestReviews,
      clientReviews: tiles.monthClientReviews,
      totalReviews: tiles.monthTotalReviews,
      testCost: 0,
      clientCost: 0,
      totalCost: 0
    };
  }, [tiles, monthWho]);
  const batches = useMemo(() => batchFilterValues(items), [items]);
  const filtered = useMemo(
    () => applyFilters(items, { tab, search, who, route, feedback, batch }),
    [items, tab, search, who, route, feedback, batch]
  );
  const visible = useMemo(() => filtered.slice(0, shown), [filtered, shown]);
  const needThumbs = visible.filter((i) => !i.thumb_url).map((i) => i.id).join(',');
  useEffect(() => {
    if (listState !== 'ready' || !needThumbs) return undefined;
    let cancelled = false;
    adminFetch(`/api/admin/critiques?view=thumbs&ids=${needThumbs}`)
      .then((r) => r.json().catch(() => ({})))
      .then((d) => {
        if (cancelled || !d.thumbs) return;
        setItems((prev) => prev.map((i) => (d.thumbs[i.id] ? { ...i, thumb_url: d.thumbs[i.id] } : i)));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [listState, needThumbs]);
  const summary = useMemo(() => {
    if (batch === 'any' || batch === RULES_TESTS_FILTER) return null;
    return batchSummary(items, batch);
  }, [items, batch]);
  async function prepareAndSubmitBatch(batchId, totalHint) {
    let remaining = typeof totalHint === 'number' ? totalHint : 1;
    let total = typeof totalHint === 'number' ? totalHint : null;
    while (remaining > 0) {
      const done = total != null ? total - remaining : 0;
      const current = total != null ? Math.min(total, done + 1) : null;
      const pct = total != null ? Math.round((done / total) * 100) : null;
      touchBatchProgress(
        current != null ? `Preparing photo ${current} of ${total}…` : 'Preparing photos…',
        pct
      );
      const prep = await adminFetch('/api/admin/critiques', { method: 'POST', body: JSON.stringify({ action: 'prepare_batch', batch_id: batchId, limit: 1 }) });
      const prepData = await prep.json().catch(() => ({}));
      if (!prep.ok) throw new Error(prepData.error || 'Prepare failed');
      remaining = prepData.remaining ?? 0;
      if (total == null && prepData.uploading != null) total = prepData.uploading;
    }
    touchBatchProgress('Submitting batch to Anthropic…', total != null ? 100 : null);
    const enq = await adminFetch('/api/admin/critiques', { method: 'POST', body: JSON.stringify({ action: 'submit_batch', batch_id: batchId }) });
    const enqData = await enq.json().catch(() => ({}));
    if (!enq.ok) throw new Error(enqData.error || 'Submit failed');
    return enqData;
  }

  async function requeueStuckItem(it) {
    if (!it.batch_id) return;
    setBatchBusy(true);
    setError('');
    try {
      const label = it.batch_label || `Re-queue ${ukDateTime(it.created_at)}`;
      const reset = await adminFetch('/api/admin/critiques', {
        method: 'POST',
        body: JSON.stringify({ action: 'requeue_stuck_batch', batch_id: it.batch_id, batch_label: label })
      });
      const resetData = await reset.json().catch(() => ({}));
      if (!reset.ok) throw new Error(resetData.error || 'Re-queue reset failed');
      const enqData = await prepareAndSubmitBatch(it.batch_id, resetData.uploading);
      touchBatchProgress(`Re-queued ${enqData.queued || 0} photo(s) (batch ${enqData.provider_id || '—'}).`, 100);
      if (label) setBatch(label);
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBatchBusy(false);
    }
  }

  const columns = useMemo(() => buildColumns(tab === 'failed', requeueStuckItem), [tab]);
  const failedTabLabel = `Failed runs (${tiles.failedCount} · ${tiles.failedCost})`;

  async function uploadFiles(items_, rows) {
    for (let i = 0; i < items_.length; i += 1) {
      touchBatchProgress(`Uploading photo ${i + 1} of ${items_.length}…`, Math.round((i / items_.length) * 100));
      const prepared = await prepareJpeg(rows[i].file);
      const byKind = Object.fromEntries(asArray(items_[i].uploads).map((u) => [u.kind, u]));
      await putSigned(byKind.working.signedUrl, prepared.working, byKind.working.token);
      await putSigned(byKind.thumb.signedUrl, prepared.thumb, byKind.thumb.token);
      for (let c = 0; c < 9; c += 1) await putSigned(byKind[`crop_${c}`].signedUrl, prepared.crops[c], byKind[`crop_${c}`].token);
    }
  }

  async function uploadAndQueue(batchName, rows) {
    setBatchBusy(true);
    setError('');
    try {
      const label = batchName || `Test batch ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      const photos = rows.map((r) => ({
        intention: r.intention, genre: r.genre, edited: r.edited, upload_filename: r.file.name
      }));
      const res = await adminFetch('/api/admin/critiques', { method: 'POST', body: JSON.stringify({ action: 'test_batch', batch_label: label, photos }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Batch create failed');
      const n = asArray(data.items).length;
      await uploadFiles(asArray(data.items), rows);
      const enqData = await prepareAndSubmitBatch(data.batch_id, n);
      setBatchProgress(`Queued ${enqData.queued || 0} photo(s) (batch ${enqData.provider_id || '—'}). Results arrive within the hour.`);
      if (label) setBatch(label);
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBatchBusy(false);
    }
  }

  async function pollBatches() {
    setBatchBusy(true);
    try {
      await adminFetch('/api/admin/critiques', { method: 'POST', body: JSON.stringify({ action: 'poll_batches' }) });
      await loadList();
      setBatchProgress('Checked batch status.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBatchBusy(false);
    }
  }

  async function switchOffModelAnswer(critiqueId) {
    setModelBusyId(critiqueId);
    setError('');
    try {
      const res = await adminFetch(`/api/admin/critiques/${critiqueId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Load failed');
      const r = data.review || {};
      const patch = await adminFetch(`/api/admin/critiques/${critiqueId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          verdict: r.verdict,
          missed_notes: r.missed_notes,
          gap_tags: r.gap_tags || [],
          annotations: r.annotations,
          finding_marks: r.finding_marks,
          is_worked_example: false
        })
      });
      const patchData = await patch.json().catch(() => ({}));
      if (!patch.ok) throw new Error(patchData.error || 'Switch off failed');
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setModelBusyId('');
    }
  }

  async function rerunMisses(batchId) {
    setBatchBusy(true);
    try {
      const res = await adminFetch('/api/admin/critiques', { method: 'POST', body: JSON.stringify({ action: 'rerun_misses', batch_id: batchId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Re-run failed');
      touchBatchProgress(`Re-run queued: ${data.label} (${data.reran || 0} photo(s)).`, 100);
      if (data.label) setBatch(data.label);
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
      {router.query.note === 'all_reviewed' ? (
        <p style={{ color: 'var(--ar-text-muted)', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 14 }}>All reviewed</p>
      ) : null}

      <div className="ar-admin-kpi-grid ar-admin-kpi-grid--critiques-six">
        <Tile loading={loading} label="To review" value={tiles.toReview} sub="Not yet reviewed by you" />
        <Tile loading={loading} label="Members' feedback" value={`${tiles.answered} / ${tiles.total}`} sub={loading ? '…' : `answered · ${tiles.notReally} "Not really"`} />
        <Tile loading={loading} label="Your verdicts" value={tiles.verdicts} sub={loading ? '…' : `${tiles.match} match / ${tiles.partial} partly / ${tiles.miss} miss`} />
        <SplitMetricTile loading={loading} label="Tests / Admin" reviews={audienceTiles.testReviews} costGbp={audienceTiles.testCost} />
        <SplitMetricTile loading={loading} label="Clients" reviews={audienceTiles.clientReviews} costGbp={audienceTiles.clientCost} />
        <SplitMetricTile loading={loading} label="Total" reviews={audienceTiles.totalReviews} costGbp={audienceTiles.totalCost} />
        <FundsTile funding={funding} loading={!funding} />
      </div>
      <p style={{ margin: '-20px 0 24px', fontSize: 12, color: 'var(--ar-text-muted)', lineHeight: 1.45 }}>
        App-tracked spend this month, £ incl 20% VAT. Testing run outside the app isn&rsquo;t included — see Credits page for your Anthropic bill.
      </p>

      <ModelAnswersPanel items={items} onSwitchOff={switchOffModelAnswer} busyId={modelBusyId} loading={loading} />

      <div className="ar-admin-card">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} style={{ background: tab === k ? 'var(--ar-orange)' : 'transparent', color: tab === k ? '#111' : 'var(--ar-text)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '5px 10px', fontWeight: tab === k ? 700 : 500, fontFamily: 'Arial, Helvetica, sans-serif' }}>{k === 'failed' ? (loading ? 'Failed runs' : failedTabLabel) : label}</button>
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
            <option value="marker">Marker feedback</option>
            <option value="marker_issue">Not right / not very useful</option>
            <option value="yes">Yes</option>
            <option value="partly">Partly</option>
            <option value="not_really">Not really</option>
            <option value="none">No answer</option>
          </select>
          <select value={batch} onChange={(e) => setBatch(e.target.value)} style={selectStyle}>
            <option value="any">Any batch</option>
            {batches.map((b) => <option key={b} value={b}>{batchFilterLabel(b)}</option>)}
          </select>
        </div>

        {summary ? <BatchSummaryCard summary={summary} onRerun={rerunMisses} onPoll={pollBatches} busy={batchBusy} /> : null}

        {listState === 'ready' ? (
          <>
            <SortableTable
              key={tab}
              columns={columns}
              rows={visible}
              rowKey={(it) => it.id}
              defaultSort="created_at"
              defaultDir="desc"
              className="ar-admin-table"
              wrapperStyle={{ overflowX: 'auto' }}
              onRowClick={(it) => {
                const q = {};
                if (tab) q.tab = tab;
                if (batch && batch !== 'any') q.batch = batch;
                router.push({ pathname: `/academy/admin/critiques/${it.id}`, query: q });
              }}
              emptyMessage="No critiques match these filters."
            />
            {filtered.length > shown ? (
              <button
                type="button"
                data-testid="critiques-load-more"
                className="ar-admin-btn"
                onClick={() => setShown((n) => n + PAGE_SIZE)}
                style={{ marginTop: 12, padding: '6px 12px', fontSize: 13 }}
              >
                Load more
              </button>
            ) : null}
          </>
        ) : (
          <LoadStatus
            noun="critiques"
            error={listState === 'error' ? (listError || 'Failed') : ''}
            onRetry={loadList}
          />
        )}

        {tab === 'failed' ? (
          <p style={{ marginTop: 10, fontSize: 13, color: 'var(--ar-text-muted)', fontFamily: 'Arial, Helvetica, sans-serif' }}>
            Failed runs never use a member credit; the cost is the AI spend only.
          </p>
        ) : null}

        <BatchUploadForm busy={batchBusy} progress={batchProgress} progressPct={batchPct} stalled={batchStalled} onQueue={uploadAndQueue} />
      </div>
    </div>
  );
}
