import { useEffect, useState } from 'react';

const FONT = 'Arial, Helvetica, sans-serif';

export default function LoadStatus({
  noun = 'critiques',
  error = '',
  onRetry,
  minHeight = 160
}) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSec((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const label = String(noun || 'critiques');
  if (error) {
    return (
      <div
        data-testid={`${label}-load-status`}
        style={{
          minHeight, textAlign: 'center', padding: 40, fontFamily: FONT,
          color: 'var(--ar-text-muted)'
        }}
      >
        <p data-testid={`${label}-load-error`} style={{ color: '#f87171', fontWeight: 700, margin: '0 0 12px' }}>
          Couldn&apos;t load {label}
        </p>
        {onRetry ? (
          <button
            type="button"
            data-testid={`${label}-retry`}
            className="ar-admin-btn"
            onClick={onRetry}
            style={{ padding: '6px 14px', fontSize: 13 }}
          >
            Retry
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div
      data-testid={`${label}-load-status`}
      className="ar-admin-loading"
      style={{ minHeight, fontFamily: FONT }}
    >
      <span className="ar-admin-load-spin" aria-hidden="true" />
      Loading {label}… {sec}s
      {sec >= 20 ? (
        <div style={{ marginTop: 8, fontWeight: 700 }}>Still loading — slower than usual.</div>
      ) : null}
    </div>
  );
}
