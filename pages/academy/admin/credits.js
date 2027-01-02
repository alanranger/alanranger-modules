import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../components/admin/AdminTabs';
import SortableTable from '../../../components/admin/SortableTable';
import { adminFetch } from '../../../lib/photo-critique/client-session';
import LoadStatus from '../../../components/admin/LoadStatus';

function critiqueDateLabel(iso) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function AdminCreditsPage() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [who, setWho] = useState('all');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ delta: '3', reason: 'promo', note: '' });
  const [budgetInput, setBudgetInput] = useState('');
  const [topupForm, setTopupForm] = useState({
    paid_on: '',
    receipt_no: '',
    credit_usd: '',
    vat_usd: ''
  });
  const [rateInput, setRateInput] = useState('0.79');
  const [funding, setFunding] = useState(null);

  function gbp(n) {
    if (n == null || !Number.isFinite(Number(n))) return '—';
    return `£${Number(n).toFixed(2)}`;
  }

  function applyFunding(next) {
    if (!next) return;
    setFunding(next);
    if (next.usd_gbp_rate != null) setRateInput(String(next.usd_gbp_rate));
  }

  async function loadFunding() {
    const res = await adminFetch('/api/photo-critique/admin-credits?funding_only=1');
    const json = await res.json().catch(() => ({}));
    if (res.ok) applyFunding(json.funding);
  }

  async function load() {
    const res = await adminFetch('/api/photo-critique/admin-credits');
    const json = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('Not an admin');
    if (!res.ok) throw new Error(json.error || 'Failed');
    setData(json);
    if (json?.summary?.budget_pounds != null) {
      setBudgetInput(String(json.summary.budget_pounds));
    }
    applyFunding(json.funding);
  }

  useEffect(() => {
    if (router.isReady && router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  useEffect(() => {
    loadFunding().catch(() => {});
    load().catch((e) => setError(e.message));
  }, []);

  const loading = !data && !error;
  function retryLoad() {
    setError('');
    loadFunding().catch(() => {});
    load().catch((e) => setError(e.message));
  }

  const accounts = useMemo(() => {
    const list = data?.accounts || [];
    const needle = q.trim().toLowerCase();
    return list.filter((a) => {
      if (who === 'real' && a.is_test) return false;
      if (who === 'test' && !a.is_test) return false;
      if (!needle) return true;
      return String(a.email || '').toLowerCase().includes(needle)
        || String(a.name || '').toLowerCase().includes(needle)
        || String(a.memberstack_id || '').toLowerCase().includes(needle)
        || String(a.id || '').toLowerCase().includes(needle);
    });
  }, [data, q, who]);

  async function addCredits() {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/admin-credits', {
        method: 'POST',
        body: JSON.stringify({
          action: 'add_credits',
          account_id: selected,
          delta: Number(form.delta),
          reason: form.reason,
          note: form.note
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveUsdRate() {
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/admin-credits', {
        method: 'POST',
        body: JSON.stringify({ action: 'set_usd_gbp_rate', usd_gbp_rate: Number(rateInput) })
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      applyFunding(json.funding);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveBudget() {
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/admin-credits', {
        method: 'POST',
        body: JSON.stringify({
          action: 'set_monthly_budget',
          budget_pounds: Number(budgetInput)
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addTopup(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/admin-credits', {
        method: 'POST',
        body: JSON.stringify({
          action: 'add_api_topup',
          paid_on: topupForm.paid_on,
          receipt_no: topupForm.receipt_no,
          credit_usd: Number(topupForm.credit_usd),
          vat_usd: Number(topupForm.vat_usd || 0)
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      setTopupForm({ paid_on: '', receipt_no: '', credit_usd: '', vat_usd: '' });
      applyFunding(json.funding);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteTopup(id) {
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/admin-credits', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete_api_topup', id })
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      applyFunding(json.funding);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleTest(account) {
    if (!account?.memberstack_id) return;
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/admin-credits', {
        method: 'POST',
        body: JSON.stringify({
          action: 'set_test_account',
          memberstack_id: account.memberstack_id,
          is_test: !account.is_test
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(json.error || 'Failed');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const s = data?.summary || {};
  const f = funding || data?.funding || null;
  const d = f?.display || {};
  const detail = (data?.accounts || []).find((a) => a.id === selected) || null;
  const leftPct = s.budget_pence != null && s.budget_pence > 0
    ? Math.max(0, 100 - (Number(s.budget_used_pct) || 0))
    : null;
  let budgetColor = 'var(--ar-orange)';
  if (leftPct != null) {
    if (leftPct < 10 || (s.budget_left_pounds != null && s.budget_left_pounds < 0)) budgetColor = '#ef4444';
    else if (leftPct < 25) budgetColor = '#f59e0b';
  }
  const usedBar = Math.min(100, Math.max(0, Number(s.budget_used_pct) || 0));

  return (
    <div className="ar-admin-container">
      <AdminTabs />
      <h1 className="ar-admin-title">Credits</h1>
      {error && data ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      {(f || loading) ? (
        <div className="ar-admin-card" style={{ marginBottom: 16 }}>
          <h2 className="ar-admin-card-title">API funding</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--ar-muted)' }}>$1 = £</label>
            <input
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              style={{ width: 64, padding: 6, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
            />
            <button type="button" disabled={busy} onClick={saveUsdRate} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '6px 10px', fontWeight: 700 }}>
              Save rate
            </button>
            <span style={{ fontSize: 12, color: 'var(--ar-muted)' }}>Main figures in £ incl. 20% VAT · muted $ beneath</span>
          </div>
          <div className="ar-admin-kpi-grid" style={{ marginBottom: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
            <div className="ar-admin-kpi-tile">
              <div className="ar-admin-kpi-label">Paid</div>
              <div className="ar-admin-kpi-value" style={{ color: 'var(--ar-orange)' }}>
                {!f ? '…' : gbp(d.paid_gbp_incl_vat)}
              </div>
              <div className="ar-admin-kpi-period" style={{ color: 'var(--ar-muted)', fontSize: 11 }}>
                {!f ? '…' : `$${d.paid_usd?.toFixed(2)} incl. VAT`}
              </div>
            </div>
            <div className="ar-admin-kpi-tile">
              <div className="ar-admin-kpi-label">App-tracked spend</div>
              <div className="ar-admin-kpi-value" style={{ color: 'var(--ar-orange)' }}>
                {!f ? '…' : gbp(d.spend_gbp_incl_vat)}
              </div>
              <div className="ar-admin-kpi-period" style={{ color: 'var(--ar-muted)', fontSize: 11 }}>
                {!f ? '…' : `$${d.spend_usd?.toFixed(2)} excl. VAT`}
              </div>
              <div className="ar-admin-kpi-period">{!f ? '…' : `Members ${gbp(d.members_gbp_incl_vat)} · Tests ${gbp(d.tests_gbp_incl_vat)}`}</div>
            </div>
            <div className="ar-admin-kpi-tile">
              <div className="ar-admin-kpi-label">Funds left</div>
              <div className="ar-admin-kpi-value" data-testid="funds-left-gbp" style={{ color: !f ? undefined : (d.remaining_gbp_incl_vat < 0 ? '#ef4444' : 'var(--ar-orange)') }}>
                {!f ? '…' : gbp(d.remaining_gbp_incl_vat)}
              </div>
              <div className="ar-admin-kpi-period" data-testid="funds-left-usd" style={{ color: 'var(--ar-muted)', fontSize: 11 }}>
                {!f ? '…' : `$${Number(d.remaining_usd || 0).toFixed(2)} credit left`}
              </div>
              <div className="ar-admin-kpi-period" style={{ color: 'var(--ar-muted)', fontSize: 11 }}>
                {!f ? '…' : (d.as_of
                  ? `Paid − used · as of ${new Date(d.as_of).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}`
                  : 'Paid − used')}
              </div>
              {d.console_mismatch ? (
                <div className="ar-admin-kpi-period" style={{ color: '#f59e0b', fontSize: 11 }}>
                  Console likely ~${Number(d.implied_console_usd).toFixed(2)} — differs by more than $5
                </div>
              ) : null}
              <div className="ar-admin-kpi-period">
                <a href="https://platform.claude.com/settings/billing" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ar-orange)', textDecoration: 'none' }}>
                  Top up in Anthropic Console ↗
                </a>
              </div>
            </div>
          </div>
          <p style={{ fontSize: 12, color: 'var(--ar-muted)', margin: '0 0 12px', lineHeight: 1.4 }}>
            Members {gbp(d.members_gbp_incl_vat)} · Tests {gbp(d.tests_gbp_incl_vat)}
            {' · '}
            Other API / Claude Code {d.other_usd == null ? 'not in this app log' : `${gbp(d.other_gbp_incl_vat)} ($${Number(d.other_usd).toFixed(2)})`}
            . Funds left is paid credits minus app-tracked spend. Claude Code and Console playground are on the Anthropic bill, not in member/test totals.
          </p>
          <form onSubmit={addTopup} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            <input type="date" required value={topupForm.paid_on} onChange={(e) => setTopupForm({ ...topupForm, paid_on: e.target.value })} style={{ padding: 6, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }} />
            <input required value={topupForm.receipt_no} onChange={(e) => setTopupForm({ ...topupForm, receipt_no: e.target.value })} placeholder="Receipt no" style={{ width: 140, padding: 6, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }} />
            <input required type="number" min="0" step="0.01" value={topupForm.credit_usd} onChange={(e) => setTopupForm({ ...topupForm, credit_usd: e.target.value })} placeholder="Credit $" style={{ width: 88, padding: 6, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }} />
            <input type="number" min="0" step="0.01" value={topupForm.vat_usd} onChange={(e) => setTopupForm({ ...topupForm, vat_usd: e.target.value })} placeholder="VAT $" style={{ width: 72, padding: 6, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }} />
            <button type="submit" disabled={busy} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '6px 10px', fontWeight: 700 }}>Add top-up</button>
          </form>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {(f?.topups || []).map((t) => (
              <li key={t.id} style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6, fontSize: 13 }}>
                <span>{t.paid_on}</span>
                <span style={{ color: 'var(--ar-muted)' }}>{t.receipt_no}</span>
                <span>${Number(t.credit_usd).toFixed(2)} + VAT ${Number(t.vat_usd).toFixed(2)} = ${Number(t.total_usd).toFixed(2)}</span>
                <button type="button" disabled={busy} onClick={() => deleteTopup(t.id)} style={{ background: 'transparent', border: '1px solid var(--ar-border)', borderRadius: 6, padding: '2px 8px', fontSize: 11, color: 'var(--ar-muted)', cursor: 'pointer' }}>Delete</button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="ar-admin-kpi-grid">
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Month</div><div className="ar-admin-kpi-value">{loading ? '…' : (s.month_key || '—')}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Granted</div><div className="ar-admin-kpi-value">{loading ? '…' : (s.granted ?? '—')}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Used</div><div className="ar-admin-kpi-value">{loading ? '…' : (s.used ?? '—')}</div></div>
        <div className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">API cost</div>
          <div className="ar-admin-kpi-value">{loading ? '…' : gbp(s.api_cost_pounds)}</div>
          <div className="ar-admin-kpi-period">This month, completed critiques</div>
          <div className="ar-admin-kpi-period">of which tests {gbp(s.api_cost_tests_pounds)}</div>
        </div>
        <div className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Avg cost per critique</div>
          <div className="ar-admin-kpi-value">{loading ? '…' : gbp(s.avg_cost_pounds)}</div>
          <div className="ar-admin-kpi-period">Route A {gbp(s.avg_route_a_pounds)} · Route B {gbp(s.avg_route_b_pounds)}</div>
        </div>
        <div className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Unfinished runs</div>
          <div className="ar-admin-kpi-value">{loading ? '…' : gbp(s.unfinished_cost_pounds)}</div>
          <div className="ar-admin-kpi-period">{loading ? '…' : `${s.unfinished_count ?? 0} runs, no credit used`}</div>
        </div>
        <div className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Monthly budget</div>
          {s.budget_pounds == null ? (
            <div className="ar-admin-kpi-value" style={{ fontSize: 18 }}>{loading ? '…' : 'Set a budget'}</div>
          ) : (
            <>
              <div className="ar-admin-kpi-value" style={{ color: budgetColor }}>
                {gbp(s.budget_left_pounds)} left of {gbp(s.budget_pounds)}
              </div>
              <div style={{ marginTop: 8, height: 8, borderRadius: 999, background: '#1f2937', overflow: 'hidden' }}>
                <div style={{ width: `${usedBar}%`, height: '100%', background: budgetColor }} />
              </div>
            </>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
            <label style={{ fontSize: 12, color: 'var(--ar-muted)' }}>Monthly API budget (£)</label>
            <input
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder="e.g. 20"
              style={{ width: 88, padding: 6, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
            />
            <button type="button" disabled={busy} onClick={saveBudget} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '6px 10px', fontWeight: 700 }}>
              Save
            </button>
          </div>
        </div>
      </div>

      <div className="ar-admin-card" style={{ marginBottom: 16 }}>
        <h2 className="ar-admin-card-title">Accounts</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by email or member id"
            style={{ width: '100%', maxWidth: 360, padding: 8, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
          />
          <select
            value={who}
            onChange={(e) => setWho(e.target.value)}
            style={{ padding: 8, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
          >
            <option value="all">All</option>
            <option value="real">Real members</option>
            <option value="test">Test accounts</option>
          </select>
        </div>
        {loading || (error && !data) ? (
          <LoadStatus noun="credits" error={error && !data ? error : ''} onRetry={retryLoad} />
        ) : (
        <SortableTable
          columns={[
            { key: 'member', label: 'Member', sortValue: (a) => a.name || a.email || a.memberstack_id || '', render: (a) => (<div><div>{a.name || a.email || '—'}</div><div style={{ color: 'var(--ar-muted)', fontSize: 12 }}>{a.email && a.name ? a.email : (a.memberstack_id || a.id)}</div></div>) },
            { key: 'plan', label: 'Plan', sortValue: (a) => a.plan || 'none', render: (a) => a.plan || 'none' },
            { key: 'allowance', label: 'Allowance', sortValue: (a) => (a.is_unlimited ? Infinity : (a.allowance ?? 0)), render: (a) => (a.is_unlimited ? '∞' : (a.allowance_label ?? (a.allowance != null ? String(a.allowance) : '—'))) },
            { key: 'purchased_left', label: 'Pack left', sortValue: (a) => a.purchased_left ?? 0, render: (a) => a.is_unlimited ? '—' : (a.purchased_left ?? 0) },
            { key: 'pack_expires_label', label: 'Pack expires', sortValue: (a) => a.pack_expires_label || '', render: (a) => a.pack_expires_label || '—' },
            { key: 'used_this_month', label: 'Used (month)', sortValue: (a) => a.used_this_month ?? 0, render: (a) => a.used_this_month ?? 0 },
            { key: 'balance', label: 'Balance', sortValue: (a) => (a.is_unlimited ? Infinity : (a.balance ?? 0)), render: (a) => (a.is_unlimited ? '∞' : a.balance ?? '—') },
            { key: 'is_unlimited', label: 'Unlimited', sortValue: (a) => (a.is_unlimited ? 1 : 0), render: (a) => (a.is_unlimited ? 'yes' : 'no') },
            { key: 'last_critique_at', label: 'Last critique', sortValue: (a) => a.last_critique_at || '', render: (a) => critiqueDateLabel(a.last_critique_at) },
            { key: 'is_test', label: 'Test account', sortValue: (a) => (a.is_test ? 1 : 0), render: (a) => (
              <button
                type="button"
                disabled={busy}
                onClick={() => toggleTest(a)}
                title={a.is_test ? 'Counts as a test — click to make real' : 'Counts as a real member — click to mark as test'}
                style={{ background: a.is_test ? '#1e3a8a' : 'transparent', color: a.is_test ? '#93c5fd' : 'var(--ar-muted)', border: '1px solid var(--ar-border)', borderRadius: 8, padding: '4px 10px', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
              >
                {a.is_test ? 'TEST ✓' : 'Mark test'}
              </button>
            ) },
            { key: 'open', label: '', sortValue: () => 0, render: (a) => (a.has_account ? <button type="button" onClick={() => setSelected(a.id)} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '6px 10px', fontWeight: 700, cursor: 'pointer' }}>Open</button> : <span style={{ color: 'var(--ar-muted)', fontSize: 12 }}>No credits yet</span>) }
          ]}
          rows={accounts}
          rowKey={(a) => a.id || a.memberstack_id}
          defaultSort="last_critique_at"
          defaultDir="desc"
          className="ar-admin-table"
          wrapperStyle={{ overflowX: 'auto' }}
          emptyMessage="No members with the tool available."
        />
        )}
      </div>

      {detail ? (
        <div className="ar-admin-card">
          <h2 className="ar-admin-card-title">Ledger · {detail.email || detail.memberstack_id}</h2>
          <p style={{ color: 'var(--ar-muted)' }}>
            Balance: {detail.is_unlimited ? 'unlimited' : detail.balance}
            {' · '}
            Sources: {Object.entries(detail.by_reason || {}).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}
          </p>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <input
              value={form.delta}
              onChange={(e) => setForm({ ...form, delta: e.target.value })}
              placeholder="Amount"
              style={{ width: 80, padding: 8, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
            />
            <select
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              style={{ padding: 8, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
            >
              <option value="admin_grant">admin_grant</option>
              <option value="promo">promo</option>
              <option value="refund">refund</option>
            </select>
            <input
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder="Note"
              style={{ flex: 1, minWidth: 160, padding: 8, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
            />
            <button type="button" disabled={busy} onClick={addCredits} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '8px 12px', fontWeight: 700 }}>
              Add credits
            </button>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--ar-muted)' }}>
                <th style={{ padding: 6 }}>When</th>
                <th style={{ padding: 6 }}>Δ</th>
                <th style={{ padding: 6 }}>Reason</th>
                <th style={{ padding: 6 }}>By</th>
                <th style={{ padding: 6 }}>Note / ref</th>
              </tr>
            </thead>
            <tbody>
              {(detail.ledger || []).map((L) => (
                <tr key={L.id} style={{ borderTop: '1px solid var(--ar-border)' }}>
                  <td style={{ padding: 6 }}>{new Date(L.created_at).toLocaleString('en-GB')}</td>
                  <td style={{ padding: 6 }}>{L.delta}</td>
                  <td style={{ padding: 6 }}>{L.reason}</td>
                  <td style={{ padding: 6 }}>{L.created_by}</td>
                  <td style={{ padding: 6 }}>{L.note || L.source_ref || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
