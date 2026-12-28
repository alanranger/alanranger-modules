import { useEffect, useState } from 'react';
import styles from '../../styles/PhotoCritique.module.css';
import siteUrls from '../../lib/site-urls';
import { authHeaders } from '../../lib/photo-critique/client-session';
import packCopy from '../../lib/photo-critique/pack-copy';

const { critiqueWord, usedOutCopy, packFirstCopy } = packCopy;

const { BOOK_121_URL } = siteUrls;

export default function CritiquePacksPanel({
  allowance,
  mode = 'out',
  onBusy,
  isDemo = false
}) {
  const [packs, setPacks] = useState([]);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const monthName = allowance?.period_label || 'this month';
  const reset = allowance?.renews_label || 'the 1st';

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

  const usedOut = usedOutCopy(allowance, monthName, isDemo);

  return (
    <div className={styles.packPanel} data-ar-pack-panel={mode}>
      {mode === 'out' ? (
        <div className={styles.packStatus}>
          <span aria-hidden="true">⚠</span>
          <span>
            <b>{usedOut}</b>
            {isDemo ? null : <> Your free critiques reset on {reset}.</>}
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
      <ul className={styles.packTerms} data-ar-pack-terms="1">
        <li>Pack critiques are valid for <b>12 months</b> from purchase.</li>
        <li>{packFirstCopy(allowance)}</li>
        <li><b>Pack critiques are yours to use, with or without a membership.</b></li>
      </ul>
      <div className={styles.packAlt} data-ar-pack-alt="1">
        Prefer to talk it through? <a href={BOOK_121_URL}>Book a 1-2-1 with Alan</a>
      </div>
    </div>
  );
}
