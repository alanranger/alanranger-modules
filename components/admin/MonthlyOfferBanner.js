import { useEffect, useState } from 'react';
import { adminFetch } from '../../lib/photo-critique/client-session';
import pc from '../../styles/PhotoCritique.module.css';

export default function MonthlyOfferBanner() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminFetch('/api/admin/monthly-offer')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setOn(Boolean(data.monthly_offer_enabled));
      })
      .catch(() => {});
  }, []);

  async function confirmToggle() {
    const next = !on;
    const msg = next
      ? 'Turn ON the £8.99 monthly offer for trial, lapsed and new visitors? Annual members will still never see it.'
      : 'Turn OFF the monthly offer? Visitors go back to today’s annual-only screens.';
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      const res = await adminFetch('/api/admin/monthly-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'toggle failed');
      setOn(Boolean(data.monthly_offer_enabled));
    } catch (err) {
      window.alert(err.message || 'Could not change the monthly offer switch.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${pc.baAutoBanner} ${on ? pc.baAutoOn : pc.baAutoOff}`}>
      <span>
        {on
          ? 'Monthly offer: ON — trial, lapsed and new visitors see £8.99/month. Annual members never see it.'
          : 'Monthly offer: OFF — visitors see today’s annual-only screens.'}
      </span>
      <button
        type="button"
        className={on ? pc.baGhost : pc.baTurnOn}
        disabled={busy}
        onClick={confirmToggle}
      >
        {on ? 'Turn off' : 'Turn on'}
      </button>
    </div>
  );
}
