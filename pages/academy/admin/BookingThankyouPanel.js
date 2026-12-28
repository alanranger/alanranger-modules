import pc from '../../../styles/PhotoCritique.module.css';

function sentStamp(iso) {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/London'
    });
  } catch (_e) {
    return '';
  }
}

function Choice({ row, onDecide, onRetry, decidingRow, rowErr }) {
  if (row.sent_at) {
    const label = row.sent_automatically
      ? `Sent automatically ${sentStamp(row.sent_at)}`
      : `Sent ${sentStamp(row.sent_at)}`;
    return <span className={pc.baSent}>{label}</span>;
  }
  if (row.send_error) {
    return (
      <div className={pc.baChoice}>
        <span className={pc.baFail}>Failed — retry</span>
        <button type="button" className={pc.baGhost} onClick={() => onRetry(row)}>Retry</button>
      </div>
    );
  }
  const v = row.decision || '';
  const busyRow = decidingRow === row.order_id;
  return (
    <div className={pc.baChoice}>
      <button
        type="button"
        className={`${pc.baAp} ${v === 'approved' ? pc.baOn : ''}`}
        disabled={busyRow}
        onClick={() => onDecide(row, v === 'approved' ? '' : 'approved')}
      >
        Approve
      </button>
      <button
        type="button"
        className={`${pc.baIg} ${v === 'ignored' ? pc.baOn : ''}`}
        disabled={busyRow}
        onClick={() => onDecide(row, v === 'ignored' ? '' : 'ignored')}
      >
        Ignore
      </button>
      {rowErr ? <span className={pc.error} style={{ display: 'block', fontSize: 12 }}>{rowErr}</span> : null}
    </div>
  );
}

function pollLabel(lastPollAt) {
  if (!lastPollAt) return 'Last checked — (not yet run)';
  const ageMs = Date.now() - new Date(lastPollAt).getTime();
  const stale = ageMs > 2 * 60 * 60 * 1000;
  const text = `Last checked ${sentStamp(lastPollAt)}`;
  return { text, stale };
}

export default function BookingThankyouPanel({
  bookingState, startDate, setStartDate, preview, busy, decidingRow, rowDecideErr, loadPreview, onDecide, onApproveAll, onSend, sendProg, confirmSend, setConfirmSend, onToggleAutomatic
}) {
  const autoOn = Boolean(bookingState?.live_enabled) && bookingState?.approval_required === false;
  const poll = pollLabel(bookingState?.last_poll_at);
  const go = preview?.sections?.go || [];
  const ask = preview?.sections?.ask || [];
  const wont = preview?.sections?.wont || [];
  const approvedRows = [...go, ...ask].filter((r) => r.decision === 'approved' && !r.sent_at);
  const nGo = go.filter((r) => !r.sent_at).length;
  const nAsk = ask.filter((r) => !r.sent_at).length;
  const nWont = preview?.sections?.counts?.wont || 0;
  const approved = approvedRows.length;
  const ignored = [...go, ...ask].filter((r) => r.decision === 'ignored').length;
  const toDecide = go.length + ask.length - approved - ignored - [...go, ...ask].filter((r) => r.sent_at).length;
  const sendIds = approvedRows.flatMap((r) => r.order_ids || [r.order_id]);

  function retryRow(row) {
    onSend(row.order_ids || [row.order_id]);
  }

  async function confirmToggle(nextOn) {
    const msg = nextOn
      ? 'Turn on automatic sending? New qualifying bookings will be emailed within the hour without asking you first.'
      : 'Turn off automatic sending? New bookings will wait on this screen until you approve and send.';
    if (!window.confirm(msg)) return;
    await onToggleAutomatic(nextOn);
  }

  return (
    <div className={pc.baPanel}>
      <h1 className={pc.baH1}>Free critique for bookings</h1>
      <div className={`${pc.baAutoBanner} ${autoOn ? pc.baAutoOn : pc.baAutoOff}`}>
        <span>
          {autoOn
            ? 'Automatic sending: ON — new bookings are emailed within the hour'
            : 'Automatic sending: OFF — new bookings wait here for you to approve'}
        </span>
        <button
          type="button"
          className={autoOn ? pc.baGhost : pc.baTurnOn}
          disabled={busy}
          onClick={() => confirmToggle(!autoOn)}
        >
          {autoOn ? 'Turn off' : 'Turn on'}
        </button>
      </div>
      <p className={poll.stale ? pc.baPollStale : pc.baPollOk}>{poll.text}</p>
      <div className={pc.baTop}>
        <div>
          <label htmlFor="ba-start">Send to orders placed on or after</label>
          <input id="ba-start" className={pc.input} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <button type="button" className={pc.baGhost} disabled={busy || !startDate} onClick={loadPreview}>Refresh list</button>
      </div>
      {preview?.sections ? (
        <>
          <div className={pc.baSummary}>
            <div className={`${pc.baSum} ${pc.baGo}`}><b>{nGo}</b>will be emailed</div>
            <div className={`${pc.baSum} ${pc.baAsk}`}><b>{nAsk}</b>needs your decision</div>
            <div className={pc.baSum}><b>{nWont}</b>won&apos;t be emailed</div>
          </div>

          <h2 className={pc.baH2}><span className={pc.baDot} style={{ background: '#4cc27c' }} />Will be emailed ({nGo})</h2>
          <p className={pc.baSub}>
            {autoOn
              ? 'New bookings in this list are emailed automatically. You can still approve or ignore before they send if they appear here first.'
              : 'Approve or Ignore each person. Nothing is sent until you approve it. Ignored people won&apos;t be shown again.'}
            {' '}Each approved person gets one free critique (1 photo + 1 re-edit).
          </p>
          {nGo && !autoOn ? <p style={{ margin: '0 0 10px' }}><button type="button" className={pc.baGhost} disabled={busy} onClick={onApproveAll}>Approve all {nGo}</button></p> : null}
          <table className={pc.baTbl}>
            <thead><tr><th>Customer</th><th>Booked</th><th>What they&apos;ll get</th><th style={{ width: 190 }}>Action</th></tr></thead>
            <tbody>
              {go.map((row) => (
                <tr key={row.order_id} data-order={row.order_id} className={row.decision === 'approved' ? pc.baApproved : (row.decision === 'ignored' ? pc.baIgnored : '')}>
                  <td>{row.name}<small>{row.booked_stamp || ''}</small></td>
                  <td>{row.booked?.name}<small>{row.booked?.when}</small></td>
                  <td className={pc.baWhat}>{row.what?.line}<small>{row.what?.sub}</small></td>
                  <td><Choice row={row} onDecide={onDecide} onRetry={retryRow} decidingRow={decidingRow} rowErr={rowDecideErr?.[row.order_id]} /></td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className={pc.baH2}><span className={pc.baDot} style={{ background: '#e0a640' }} />Needs your decision ({nAsk})</h2>
          <p className={pc.baSub}>The system can&apos;t be sure about these. Nothing is sent until you choose.</p>
          <table className={pc.baTbl}>
            <thead><tr><th>Customer</th><th>Bought</th><th>Why it&apos;s unclear</th><th>Your choice</th></tr></thead>
            <tbody>
              {ask.map((row) => (
                <tr key={row.order_id} data-order={row.order_id} className={row.decision === 'approved' ? pc.baApproved : (row.decision === 'ignored' ? pc.baIgnored : '')}>
                  <td>{row.name}<small>{row.booked_stamp || ''}</small></td>
                  <td>{row.product}</td>
                  <td>{row.why}<span className={pc.baFlag}>Shown here so nothing new slips through unseen</span></td>
                  <td><Choice row={row} onDecide={onDecide} onRetry={retryRow} decidingRow={decidingRow} rowErr={rowDecideErr?.[row.order_id]} /></td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className={pc.baH2}><span className={pc.baDot} style={{ background: '#6b7582' }} />Won&apos;t be emailed ({nWont})</h2>
          <p className={pc.baSub}>For information only. Each has a plain reason.</p>
          <table className={pc.baTbl}>
            <thead><tr><th>Customer</th><th>Bought</th><th>Reason</th></tr></thead>
            <tbody>
              {wont.map((g) => (
                <tr key={g.reason} className={pc.baGrey}>
                  <td>{g.count > 1 ? `${g.count} customers` : (g.names[0] || 'Customer')}</td>
                  <td>{g.product}</td>
                  <td>{g.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {sendProg ? (
            <div style={{ margin: '10px 0' }}>
              <div style={{ height: 8, background: 'rgba(255,255,255,0.08)', borderRadius: 8, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${sendProg.total ? Math.round((sendProg.done / sendProg.total) * 100) : 0}%`, background: '#e07a10' }} />
              </div>
              <p className={pc.hint}>{sendProg.done} of {sendProg.total} · {sendProg.total ? Math.round((sendProg.done / sendProg.total) * 100) : 0}%</p>
              {(sendProg.items || []).map((it) => (
                <p key={it.order_id} className={it.ok && !it.skip ? pc.baSent : pc.baFail}>
                  {it.name || it.order_id}: {it.ok && !it.skip ? 'sent' : (it.skip || it.error || 'failed')}
                </p>
              ))}
            </div>
          ) : null}

          <div className={pc.baFoot}>
            <p>
              <span>{approved} approved · {ignored} ignored · {toDecide} to decide</span>
              <br />
              {autoOn
                ? 'Automatic thank-yous run every hour. Reminders still go after each event. Use Turn off if you want to approve each booking yourself.'
                : 'Sends now to the approved customers only. Reminders then go automatically after each event.'}
            </p>
            {!autoOn ? (
              confirmSend ? (
                <div>
                  <p className={pc.hint}>Send {approved} thank-you emails to real customers now? This can&apos;t be undone.</p>
                  <button type="button" className={pc.baBtn} disabled={busy} onClick={() => onSend(sendIds)}>Send {approved} thank-you email{approved === 1 ? '' : 's'} now</button>
                  {' '}
                  <button type="button" className={pc.baGhost} onClick={() => setConfirmSend(false)}>Cancel</button>
                </div>
              ) : (
                <button type="button" className={pc.baBtn} disabled={busy || approved < 1} onClick={() => setConfirmSend(true)}>
                  Send {approved} thank-you email{approved === 1 ? '' : 's'} now
                </button>
              )
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}