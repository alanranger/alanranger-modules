import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import AdminTabs from '../../../components/admin/AdminTabs';
import { SortableTh, useTableSort } from '../../../components/admin/SortableTable';
import { adminFetch } from '../../../lib/photo-critique/client-session';
import LoadStatus from '../../../components/admin/LoadStatus';
import pc from '../../../styles/PhotoCritique.module.css';

const SORT_COLS = [
  { key: 'name' },
  { key: 'source', sortValue: (r) => r.source_label || r.source || '' },
  { key: 'invited', sortValue: (r) => r.invite_sent_at || r.created_at },
  { key: 'photos_used' },
  { key: 'reedits_used' },
  { key: 'pack_used', sortValue: (r) => Number(r.pack_used) || 0 },
  { key: 'expires', sortValue: (r) => r.access_expires_at || r.invite_expires_at || '' },
  { key: 'status' },
  { key: 'link' }
];

const PREVIEW_COLS = [
  { key: 'order_date' },
  { key: 'name' },
  { key: 'product' },
  { key: 'event_date' },
  { key: 'verdict' }
];

const emptyForm = {
  name: '', email: '', photos: '3', re_edits_per_photo: '1', access_days: '30', email_invite_now: false
};

export default function CritiqueDemoAdmin() {
  const router = useRouter();
  const [invites, setInvites] = useState([]);
  const [bookingStats, setBookingStats] = useState(null);
  const [bookingState, setBookingState] = useState(null);
  const [unclassified, setUnclassified] = useState([]);
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const { sortColumn, sortDir, handleSort, sortedRows } = useTableSort('invited', 'desc');
  const previewSort = useTableSort('order_date', 'desc');
  const [startDate, setStartDate] = useState('');
  const [preview, setPreview] = useState(null);
  const [confirmLive, setConfirmLive] = useState(false);
  const [sendProg, setSendProg] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [copiedCell, setCopiedCell] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmSendId, setConfirmSendId] = useState('');
  const [confirmPurgeId, setConfirmPurgeId] = useState('');

  async function load() {
    const res = await adminFetch('/api/photo-critique/demo-admin');
    const json = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('Not an admin');
    if (!res.ok) throw new Error(json.error || 'Failed');
    setInvites(json.invites || []);
    setBookingStats(json.booking_stats || null);
    setBookingState(json.booking_state || null);
    setUnclassified(json.unclassified || []);
    if (json.booking_state?.start_date) setStartDate(json.booking_state.start_date);
    setLoading(false);
  }

  useEffect(() => {
    load().catch((e) => { setError(e.message); setLoading(false); });
  }, []);

  useEffect(() => {
    if (router.isReady && router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = invites.filter((row) => {
      if (sourceFilter !== 'all' && (row.source || 'manual') !== sourceFilter) return false;
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (q && !`${row.name} ${row.email}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortedRows(filtered, SORT_COLS);
  }, [invites, sourceFilter, statusFilter, search, sortedRows]);

  const previewRows = useMemo(
    () => previewSort.sortedRows(preview?.rows || [], PREVIEW_COLS),
    [preview, previewSort.sortedRows]
  );

  async function post(body, reload = true) {
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch('/api/photo-critique/demo-admin', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed');
      if (reload) await load();
      return json;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function copyCell(id, kind, text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCell(`${id}:${kind}`);
    } catch (_e) {
      setCopied(text);
    }
  }

  async function loadPreview() {
    if (!startDate) {
      setError('Pick a start date first');
      return;
    }
    const json = await post({ action: 'booking_preview', start_date: startDate }, false);
    if (json) {
      setPreview(json);
      setConfirmLive(false);
    }
  }

  async function switchOnAndSend() {
    const qualify = (preview?.rows || []).filter((r) => String(r.verdict || '').startsWith('qualify'));
    setSendProg({ total: qualify.length, done: 0, fails: [] });
    for (const row of qualify) {
      const json = await post({ action: 'booking_send_one', order_id: row.order_id }, false);
      setSendProg((p) => ({
        total: p.total,
        done: p.done + 1,
        fails: json?.ok && !json.skip ? p.fails : [...p.fails, { order: row.order_number, reason: json?.skip || json?.error || 'failed' }]
      }));
    }
    await post({ action: 'booking_go_live', start_date: startDate }, true);
    setConfirmLive(false);
  }

  async function createInvite(e) {
    e.preventDefault();
    const json = await post({
      action: 'create',
      name: form.name,
      email: form.email,
      photos: Number(form.photos),
      re_edits_per_photo: Number(form.re_edits_per_photo),
      access_days: Number(form.access_days),
      email_invite_now: Boolean(form.email_invite_now)
    });
    if (!json) return;
    const text = json.paste_message || json.link;
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Invite link and message copied.');
    } catch (_e) {
      setCopied(json.link || 'Created.');
    }
  }

  return (
    <div className={pc.demoAdmin} style={{ maxWidth: 1800, width: '100%', padding: '20px 24px' }}>
      <AdminTabs />
      <h1 style={{ fontSize: 22, margin: '8px 0 16px' }}>Critique demo invites</h1>
      {loading || error ? (
        <LoadStatus
          noun="demo invites"
          error={error}
          onRetry={() => { setError(''); setLoading(true); load().catch((e) => { setError(e.message); setLoading(false); }); }}
        />
      ) : null}
      {copied ? <p className={pc.hint}>{copied}</p> : null}

      <form className={pc.demoForm} onSubmit={createInvite}>
        <label>Name<input className={pc.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
        <label>Email<input className={pc.input} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
        <label>Photos<input className={pc.input} type="number" min="1" max="10" value={form.photos} onChange={(e) => setForm({ ...form, photos: e.target.value })} /></label>
        <label>Re-edits per photo<input className={pc.input} type="number" min="0" max="10" value={form.re_edits_per_photo} onChange={(e) => setForm({ ...form, re_edits_per_photo: e.target.value })} /></label>
        <label>Access lasts (days)<input className={pc.input} type="number" min="1" max="90" value={form.access_days} onChange={(e) => setForm({ ...form, access_days: e.target.value })} /></label>
        <label className={pc.demoCheck}>
          <input type="checkbox" checked={form.email_invite_now} onChange={(e) => setForm({ ...form, email_invite_now: e.target.checked })} />
          Email the invite now
        </label>
        <button type="submit" className={pc.btn} disabled={busy}>Create invite and copy link</button>
      </form>

      {bookingStats ? (
        <p className={pc.hint}>
          Booking thank-you: {bookingStats.sent} sent · {bookingStats.used} used · {bookingStats.reedits} re-edits · {bookingStats.packs} packs bought · ${bookingStats.cost_usd} AI cost
        </p>
      ) : null}

      <div className="ar-admin-card" style={{ padding: 16, margin: '0 0 16px' }}>
        <h2 className="ar-admin-card-title" style={{ fontSize: 16, margin: '0 0 8px' }}>Booking thank-you</h2>
        <p style={{ margin: '0 0 10px', fontWeight: 700, color: bookingState?.live_enabled ? '#22c55e' : 'var(--ar-muted, #94a3b8)' }}>
          {bookingState?.live_enabled
            ? `Live emails: ON since ${bookingState.start_date || bookingState.go_live_at}`
            : 'Live emails: OFF'}
        </p>
        <div className="ar-admin-filters" style={{ margin: '0 0 10px' }}>
          <label className={pc.hint} style={{ display: 'flex', flexDirection: 'column', gap: 4 }} title="Orders on or after this date qualify">Start date
            <input className={pc.input} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <button type="button" className={pc.btn} disabled={busy || !startDate} onClick={loadPreview}>Load preview</button>
        </div>
        <p className={pc.hint} style={{ margin: '0 0 10px' }}>
          Past events: email 1 only, expiry 30 days from send, no reminder. Future events keep the 2–3 day reminder.
        </p>
        {preview?.counts ? (
          <p className={pc.hint} style={{ margin: '0 0 10px' }}>
            {preview.counts.invite} would be invited · {preview.counts.excluded} excluded · {preview.counts.unclassified} unclassified
            {preview.counts.skip_member ? ` · ${preview.counts.skip_member} skip: member` : ''}
            {preview.counts.skip_12m ? ` · ${preview.counts.skip_12m} skip: 12-month` : ''}
          </p>
        ) : null}
        {previewRows.length ? (
          <div className={pc.scroll} style={{ overflowX: 'hidden', maxWidth: '100%' }}>
            <table className={`${pc.stack} ${pc.demoTable}`}>
              <thead>
                <tr>
                  <SortableTh column="order_date" label="Order date" title="Squarespace order date" sortColumn={previewSort.sortColumn} sortDir={previewSort.sortDir} onSort={previewSort.handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
                  <SortableTh column="name" label="Buyer" title="Buyer name — email is masked" sortColumn={previewSort.sortColumn} sortDir={previewSort.sortDir} onSort={previewSort.handleSort} className="ar-sortable-th" />
                  <SortableTh column="product" label="Product" title="Line that drove the verdict" sortColumn={previewSort.sortColumn} sortDir={previewSort.sortDir} onSort={previewSort.handleSort} className="ar-sortable-th" />
                  <SortableTh column="event_date" label="Event date" title="Parsed event date, if any" sortColumn={previewSort.sortColumn} sortDir={previewSort.sortDir} onSort={previewSort.handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
                  <SortableTh column="verdict" label="Verdict" title="What would happen if you switch on" sortColumn={previewSort.sortColumn} sortDir={previewSort.sortDir} onSort={previewSort.handleSort} className="ar-sortable-th" />
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={row.order_id || row.order_number}>
                    <td className={pc.demoFit} title={row.order_date}>{row.order_date || '—'}</td>
                    <td title={`${row.name} · ${row.email_masked}`}>{row.name}<br /><span className={pc.hint}>{row.email_masked}</span></td>
                    <td title={row.product}>{row.product || '—'}</td>
                    <td className={pc.demoFit} title={row.event_rule ? `${row.event_date} · ${row.event_rule}` : (row.event_date || 'No event date')}>
                      {row.event_date || '—'}
                      {row.event_rule ? <><br /><span className={pc.hint}>{row.event_rule === 'start_plus_2_weeks' ? 'estimated: start + 2 weeks' : row.event_rule === 'last_session' ? 'last session' : row.event_rule}</span></> : null}
                    </td>
                    <td title={row.verdict}>{row.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {sendProg ? (
          <div style={{ margin: '10px 0' }}>
            <div style={{ height: 8, background: 'rgba(255,255,255,0.08)', borderRadius: 8, overflow: 'hidden' }}>
              <div style={{
                height: '100%',
                width: `${sendProg.total ? Math.round((sendProg.done / sendProg.total) * 100) : 0}%`,
                background: '#E57200'
              }}
              />
            </div>
            <p className={pc.hint}>{sendProg.done} of {sendProg.total} sent</p>
            {sendProg.fails.map((f) => (
              <p key={f.order} className={pc.error}>#{f.order}: {f.reason}</p>
            ))}
          </div>
        ) : null}
        {preview?.counts?.invite && !bookingState?.live_enabled ? (
          confirmLive ? (
            <div>
              <p className={pc.hint}>This will send {preview.counts.invite} thank-you emails now to real customers. Continue?</p>
              <button type="button" className={pc.btn} disabled={busy} onClick={switchOnAndSend}>Send {preview.counts.invite} emails</button>
              {' '}
              <button type="button" className={pc.btn} disabled={busy} onClick={() => setConfirmLive(false)}>Cancel</button>
            </div>
          ) : (
            <button type="button" className={pc.btn} disabled={busy} onClick={() => setConfirmLive(true)}>Switch on and send</button>
          )
        ) : null}
      </div>
      <div className="ar-admin-filters" style={{ margin: '0 0 12px' }}>
        <label className={pc.hint} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>Search
          <input className={pc.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" />
        </label>
        <label className={pc.hint} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>Source
          <select className={pc.input} value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
            <option value="all">all invites</option>
            <option value="manual">manual</option>
            <option value="booking_thank_you">booking thank-you</option>
            <option value="booking_thankyou_test">booking test</option>
          </select>
        </label>
        <label className={pc.hint} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>Status
          <select className={pc.input} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">all statuses</option>
            <option value="Active">Active</option>
            <option value="Converted">Converted</option>
            <option value="Revoked">Revoked</option>
            <option value="Expired">Expired</option>
          </select>
        </label>
      </div>

      <div className={pc.scroll} style={{ overflowX: 'hidden', maxWidth: '100%' }}>
        <table className={`${pc.stack} ${pc.demoTable}`}>
          {/* demoFit columns shrink to counts/dates */}
          <thead>
            <tr>
              <SortableTh column="name" label="Invitee" title="Person invited — click to sort" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className="ar-sortable-th" />
              <SortableTh column="source" label="Source" title="Manual invite or booking thank-you" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
              <SortableTh column="invited" label="Invited" title="When the invite was created" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
              <SortableTh column="photos_used" label="Photos" title="Photos used of the demo allowance" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
              <SortableTh column="reedits_used" label="Re-edits" title="Re-edit critiques used of the allowance" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
              <SortableTh column="pack_used" label="Pack" title="Pack critiques used of packs bought" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className={`ar-sortable-th ${pc.demoFit}`} />
              <SortableTh column="expires" label="Expires" title="When demo access ends" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className="ar-sortable-th" />
              <SortableTh column="status" label="Status" title="Active, converted, revoked or expired" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className="ar-sortable-th" />
              <SortableTh column="link" label="Link" title="Invite URL — truncated; hover the cell for the full link" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} className={`ar-sortable-th ${pc.demoLinkCol}`} />
              <th title="Copy, email, extend, revoke or delete">Actions</th>
            </tr>
          </thead>
          <tbody>
            {!visible.length ? (
              <tr>
                <td colSpan={10} className={pc.hint}>No invites match these filters.</td>
              </tr>
            ) : visible.map((row) => (
              <tr key={row.id}>
                <td data-l="Invitee" title={`${row.name} · ${row.email}`}><b>{row.name}</b><br /><span className={pc.hint}>{row.email}</span></td>
                <td data-l="Source" className={pc.demoFit} title={row.source_label || 'Manual'}>{row.source_label || 'Manual'}</td>
                <td data-l="Invited" className={pc.demoFit} title={new Date(row.invite_sent_at || row.created_at).toLocaleString('en-GB')}>
                  {new Date(row.invite_sent_at || row.created_at).toLocaleString('en-GB', {
                    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
                  })}
                </td>
                <td data-l="Photos" className={pc.demoFit} title={`${row.photos_used} of ${row.photos_allowed} demo photos used`}>{row.photos_used} of {row.photos_allowed}</td>
                <td data-l="Re-edits" className={pc.demoFit} title={`${row.reedits_used} of ${row.reedits_allowed} re-edits used`}>{row.reedits_used} of {row.reedits_allowed}</td>
                <td data-l="Pack" className={pc.demoFit} title={row.pack_bought ? `${row.pack_used} of ${row.pack_bought} pack critiques used` : 'No pack purchased'}>
                  {row.pack_bought ? `${row.pack_used} of ${row.pack_bought}` : '—'}
                </td>
                <td data-l="Expires" title={row.expires_admin || row.expires_label}>{row.expires_admin || row.expires_label}</td>
                <td data-l="Status" title={row.status} className={`${pc.st} ${row.status === 'Active' || row.status === 'Converted' ? pc.stOk : row.status === 'Revoked' ? pc.stX : pc.stDone}`}>
                  {row.status === 'Converted' ? 'Converted · pack buyer' : row.status}
                  {row.invite_last_error ? <span className={pc.error} style={{ display: 'block', fontWeight: 400 }}>{row.invite_last_error}</span> : null}
                </td>
                <td data-l="Invite link" className={pc.demoLinkCol}>
                  <span
                    className={`${pc.demoLink} ${row.link_live ? '' : pc.demoLinkDead}`}
                    title={row.link}
                    data-invite-link={row.link}
                  >
                    {row.link}
                  </span>
                  {row.link_live ? null : <span className={pc.demoLinkNote}>no longer works</span>}
                </td>
                <td data-l="Actions" className={pc.demoActions}>
                  <div className={pc.acts}>
                    <button
                      type="button"
                      className={pc.actCopy}
                      title="Copy the invite URL"
                      onClick={() => copyCell(row.id, 'link', row.link)}
                    >
                      {copiedCell === `${row.id}:link` ? 'Copied' : 'Copy link'}
                    </button>
                    <button
                      type="button"
                      className={pc.actCopy}
                      title="Copy a paste-ready invite message"
                      onClick={() => copyCell(row.id, 'message', row.paste_message)}
                    >
                      {copiedCell === `${row.id}:message` ? 'Copied' : 'Copy message'}
                    </button>
                    {row.invite_email_eligible && confirmSendId !== row.id ? (
                      <button
                        type="button"
                        className={pc.actSend}
                        disabled={busy || row.invite_resend_in_sec > 0}
                        title={row.invite_resend_in_sec > 0
                          ? 'Wait 10 minutes between sends'
                          : (row.invite_sent_at ? 'Email the invite again' : 'Email the invite now')}
                        onClick={() => setConfirmSendId(row.id)}
                      >
                        {row.invite_sent_at
                          ? (row.invite_resend_in_sec > 0 ? 'Resend (wait)' : 'Resend')
                          : 'Send email'}
                      </button>
                    ) : null}
                    {confirmSendId === row.id ? (
                      <>
                        <button
                          type="button"
                          className={pc.actSend}
                          disabled={busy}
                          title={`Send the invite email to ${row.email}`}
                          onClick={async () => {
                            const json = await post({ action: 'send_invite_email', invite_id: row.id });
                            if (json) setConfirmSendId('');
                          }}
                        >
                          Send
                        </button>
                        <button type="button" className={pc.actCopy} disabled={busy} title="Don't send" onClick={() => setConfirmSendId('')}>Cancel</button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className={pc.actPlus}
                      disabled={busy || row.converted}
                      onClick={() => post({ action: 'add_photo', invite_id: row.id })}
                      title={row.converted ? 'Pack buyers use purchased credits' : 'Allow one more original photo on this demo'}
                    >
                      +1 photo
                    </button>
                    <button
                      type="button"
                      className={pc.actPlus}
                      disabled={busy || row.converted}
                      onClick={() => post({ action: 'add_days', invite_id: row.id })}
                      title={row.converted ? 'No demo extension after pack purchase' : 'Add 7 days to this demo'}
                    >
                      +7 days
                    </button>
                    {(row.source === 'booking_thank_you' || row.source === 'booking_thankyou_test') && !row.reminder_sent_at ? (
                      <button
                        type="button"
                        className={pc.actSend}
                        disabled={busy}
                        title="Send the after-event email 2 or 2b now"
                        onClick={() => post({ action: 'booking_reminder', invite_id: row.id })}
                      >
                        Send reminder
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={pc.actRevoke}
                      disabled={busy || row.status === 'Revoked'}
                      title={row.converted
                        ? 'Block sign-in and uploads. Pack credits stay until used or expired.'
                        : row.status === 'Revoked'
                          ? 'This demo is already revoked'
                          : 'Stop this demo now. The row stays in the table.'}
                      onClick={() => post({ action: 'revoke', invite_id: row.id })}
                    >
                      Revoke
                    </button>
                    {confirmPurgeId === row.id ? (
                      <>
                        <button
                          type="button"
                          className={pc.actDelete}
                          disabled={busy}
                          title="Permanently delete this invite, critiques and account"
                          onClick={async () => {
                            const json = await post({ action: 'purge', invite_id: row.id });
                            if (json) setConfirmPurgeId('');
                          }}
                        >
                          Confirm delete
                        </button>
                        <button type="button" className={pc.actCopy} disabled={busy} title="Don't delete" onClick={() => setConfirmPurgeId('')}>Cancel</button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={pc.actDelete}
                        disabled={busy}
                        title="Permanently delete this invite and its records"
                        onClick={() => setConfirmPurgeId(row.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {unclassified.length ? (
        <div style={{ marginTop: 24 }}>
          <h2 className="ar-admin-card-title" style={{ fontSize: 16, margin: '0 0 8px' }}>Unclassified — not sent</h2>
          <table className={`${pc.stack} ${pc.demoTable}`}>
            <thead>
              <tr>
                <th title="Product the classifier could not place">Product</th>
                <th title="Squarespace order number">Order</th>
                <th title="Order date">Date</th>
              </tr>
            </thead>
            <tbody>
              {unclassified.map((row) => (
                <tr key={row.id}>
                  <td data-l="Product">{row.product_title || '—'}<br /><span className={pc.hint}>{row.reason}</span></td>
                  <td data-l="Order">#{row.order_number || row.order_id}</td>
                  <td data-l="Date">{row.order_date || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
