import { useEffect, useState } from 'react';
import styles from '../../styles/PhotoCritique.module.css';
import siteUrls from '../../lib/site-urls';
import { authHeaders } from '../../lib/photo-critique/client-session';

const { BOOK_121_URL, CHECKOUT_URL } = siteUrls;

function critiqueWord(n) {
  return Number(n) === 1 ? 'critique' : 'critiques';
}

export default function CritiquePacksPanel({
  allowance,
  mode = 'out',
  onBusy
}) {
  const [packs, setPacks] = useState([]);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const plan = allowance?.plan;
  const monthly = Number(allowance?.allowance);
  const monthName = allowance?.period_label || 'this month';
  const reset = allowance?.renews_label || 'the 1st';
  const purchased = Number(allowance?.purchased_left) || 0;
  const paused = !!allowance?.purchased_paused;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch('/api/photo-critique/packs', { headers });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load packs');
        if (!cancelled) setPacks(data.packs || []);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load packs');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function buy(packKey) {
    if (busyKey) return;
    setBusyKey(packKey);
    setError('');
    if (onBusy) onBusy(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/stripe/create-pack-checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({ pack_key: packKey })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Checkout failed');
      if (!data.url) throw new Error('Checkout URL missing');
      window.location.assign(data.url);
    } catch (err) {
      setError(err.message || 'Checkout failed');
      setBusyKey('');
      if (onBusy) onBusy(false);
    }
  }

  if (paused) {
    return (
      <div className={styles.packPanel} data-ar-pack-panel="lapsed">
        <div className={styles.packLapsed}>
          Your annual membership has ended, so your <strong>{purchased} pack {critiqueWord(purchased)} are paused</strong>.
          Renew your membership and they&apos;ll be restored, as long as it&apos;s within 12 months of when you bought them
          {allowance?.pack_expires_label ? <> (valid until {allowance.pack_expires_label})</> : null}.
        </div>
        <a className={styles.packBtn} href={CHECKOUT_URL} style={{ maxWidth: 260, textAlign: 'center', textDecoration: 'none' }}>
          Renew annual membership
        </a>
      </div>
    );
  }

  const usedMonth = Number.isFinite(monthly)
    ? `You've used your ${monthly} ${critiqueWord(monthly)} for ${monthName}.`
    : `You've used your free critiques for ${monthName}.`;

  return (
    <div className={styles.packPanel} data-ar-pack-panel={mode}>
      {mode === 'out' ? (
        <div className={styles.packStatus}>
          <span aria-hidden="true">⚠</span>
          <span>
            <b>{usedMonth}</b> Your free critiques reset on {reset}.
          </span>
        </div>
      ) : null}
      <p className={styles.packIntro}>Want feedback on more photos now? Top up with a critique pack:</p>
      {error ? <p className={styles.packError}>{error}</p> : null}
      <div className={styles.packGrid}>
        {packs.map((p) => (
          <div key={p.pack_key} className={`${styles.packCard} ${p.badge === 'MOST POPULAR' ? styles.packBest : ''}`}>
            <div className={styles.packTag}>{p.badge || '\u00a0'}</div>
            <div className={styles.packN}>{p.credits} <small>{critiqueWord(p.credits)}</small></div>
            <div className={styles.packPrice}>{p.price_label}</div>
            <div className={styles.packEach}>{p.each_label}</div>
            <button
              type="button"
              className={styles.packBtn}
              disabled={!!busyKey}
              onClick={() => buy(p.pack_key)}
            >
              {busyKey === p.pack_key ? 'Opening checkout…' : `Buy ${p.credits} critiques`}
            </button>
          </div>
        ))}
      </div>
      <ul className={styles.packTerms}>
        <li>Pack critiques are valid for <b>12 months</b> from purchase.</li>
        <li>
          {Number.isFinite(monthly)
            ? <>Your {monthly} free monthly {critiqueWord(monthly)} are always used first; pack critiques after.</>
            : <>Your free monthly critiques are always used first; pack critiques after.</>}
        </li>
        <li>Pack critiques need an <b>active annual membership</b>. If your membership lapses you can&apos;t use them, but if you renew, any unused critiques still within 12 months of purchase are restored.</li>
      </ul>
      <div className={styles.packAlt}>
        Prefer to talk it through? <a href={BOOK_121_URL}>Book a 1-2-1 with Alan</a>
      </div>
    </div>
  );
}
