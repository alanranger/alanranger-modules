export default function DemoPackCounts({
  demo,
  allowance,
  canOfferPacks,
  onBuy,
  styles
}) {
  if (!demo) return null;
  const packLeft = Math.max(0, Number(allowance?.purchased_left) || 0);
  const packWord = packLeft === 1 ? 'critique' : 'critiques';
  return (
    <>
      <div className={styles.counts} aria-live="polite">
        <span className={styles.countItem} data-ar-demo-count="1">
          <span className={styles.demoCountLabel}>Demo</span>
          <strong>{`${demo.photos_left} of ${demo.photos_allowed}`}</strong>
          photos left
        </span>
        <span className={styles.countItem} data-ar-days-count="1">
          <strong>{demo.days_left == null ? '—' : `${demo.days_left} days`}</strong>
          left · until {demo.expires_label || '—'}
        </span>
        {packLeft > 0 ? (
          <span className={styles.countItem} data-ar-pack-count="1">
            <span className={styles.demoCountLabel}>Pack</span>
            <strong>{`${packLeft} pack`}</strong>
            {packWord} left
            {allowance?.pack_expires_label ? ` · valid to ${allowance.pack_expires_label}` : ''}
          </span>
        ) : null}
        {canOfferPacks && onBuy ? (
          <button type="button" className={styles.buyBtn} onClick={onBuy}>
            Buy a critique pack
          </button>
        ) : null}
      </div>
      {packLeft > 0 ? (
        <p className={styles.hint} style={{ marginTop: -8, marginBottom: 14 }}>
          {demo.photos_left > 0
            ? 'Use them here — drop a JPG below. Demo photos first, then pack.'
            : 'Use them here — drop a JPG below. This uses 1 pack critique.'}
        </p>
      ) : null}
    </>
  );
}
