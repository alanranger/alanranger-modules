import { useEffect, useState } from 'react';
import {
  getHandoffDebugSteps,
  isHandoffDebug
} from '../../lib/photo-critique/handoff-debug';

const wrap = {
  position: 'fixed',
  right: 12,
  bottom: 12,
  zIndex: 9999,
  maxWidth: 420,
  maxHeight: '40vh',
  overflow: 'auto',
  background: '#111827',
  color: '#e5e7eb',
  border: '1px solid #374151',
  borderRadius: 8,
  padding: 12,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 13,
  fontWeight: 400,
  lineHeight: 1.4
};

export default function HandoffDebugPanel() {
  const [steps, setSteps] = useState([]);
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!isHandoffDebug()) return undefined;
    setOn(true);
    setSteps(getHandoffDebugSteps());
    function refresh() {
      setSteps(getHandoffDebugSteps());
    }
    window.addEventListener('ar-handoff-debug', refresh);
    return () => window.removeEventListener('ar-handoff-debug', refresh);
  }, []);

  if (!on) return null;
  return (
    <div data-testid="ar-handoff-debug" style={wrap}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Hand-off debug</div>
      {steps.length === 0 ? <div>Waiting for steps…</div> : null}
      {steps.map((row, i) => (
        <div key={`${row.t}-${i}`} style={{ marginBottom: 6, color: /fail|error|401|invalid/i.test(`${row.step}${row.detail}`) ? '#f87171' : '#e5e7eb' }}>
          <div>{row.step}</div>
          <div style={{ color: '#9ca3af' }}>{row.detail}</div>
        </div>
      ))}
    </div>
  );
}
