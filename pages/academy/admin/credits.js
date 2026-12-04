import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ADMIN_TABS } from '../../../lib/photo-critique/admin-tabs';
import { adminFetch } from '../../../lib/photo-critique/client-session';

export default function AdminCreditsPage() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ delta: '3', reason: 'promo', note: '' });

  async function load() {
    const res = await adminFetch('/api/photo-critique/admin-credits');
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

  const accounts = useMemo(() => {
    const list = data?.accounts || [];
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((a) =>
      String(a.email || '').toLowerCase().includes(needle)
      || String(a.memberstack_id || '').toLowerCase().includes(needle)
      || String(a.id).toLowerCase().includes(needle)
    );
  }, [data, q]);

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

  const s = data?.summary || {};
  const detail = (data?.accounts || []).find((a) => a.id === selected) || null;

  return (
    <div className="ar-admin-container">
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        {ADMIN_TABS.map((t) => (
          <Link key={t.href} href={t.href} style={{ color: t.href.includes('/credits') ? 'var(--ar-orange)' : 'var(--ar-muted)' }}>{t.label}</Link>
        ))}
      </div>
      <h1 className="ar-admin-title">Credits</h1>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="ar-admin-kpi-grid">
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Month</div><div className="ar-admin-kpi-value">{s.month_key || '—'}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Granted</div><div className="ar-admin-kpi-value">{s.granted ?? '—'}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">Used</div><div className="ar-admin-kpi-value">{s.used ?? '—'}</div></div>
        <div className="ar-admin-kpi-tile"><div className="ar-admin-kpi-label">API cost (p)</div><div className="ar-admin-kpi-value">{s.api_cost_pence ?? '—'}</div></div>
      </div>

      <div className="ar-admin-card" style={{ marginBottom: 16 }}>
        <h2 className="ar-admin-card-title">Accounts</h2>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter by email or member id"
          style={{ width: '100%', maxWidth: 360, marginBottom: 12, padding: 8, borderRadius: 8, border: '1px solid var(--ar-border)', background: '#0b0f14', color: '#fff' }}
        />
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--ar-muted)' }}>
                <th style={{ padding: 8 }}>Email / member</th>
                <th style={{ padding: 8 }}>Balance</th>
                <th style={{ padding: 8 }}>Unlimited</th>
                <th style={{ padding: 8 }} />
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} style={{ borderTop: '1px solid var(--ar-border)' }}>
                  <td style={{ padding: 8 }}>
                    <div>{a.email || '—'}</div>
                    <div style={{ color: 'var(--ar-muted)', fontSize: 12 }}>{a.memberstack_id || a.id}</div>
                  </td>
                  <td style={{ padding: 8 }}>{a.is_unlimited ? '∞' : a.balance}</td>
                  <td style={{ padding: 8 }}>{a.is_unlimited ? 'yes' : 'no'}</td>
                  <td style={{ padding: 8 }}>
                    <button type="button" onClick={() => setSelected(a.id)} style={{ background: 'var(--ar-orange)', border: 0, borderRadius: 8, padding: '6px 10px', fontWeight: 700 }}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
