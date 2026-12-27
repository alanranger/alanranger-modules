import { critiqueHandoffHref, buildCritiqueReturnUrl, LOGIN_URL } from '../../lib/photo-critique/client-session';

const FONT = 'Arial, Helvetica, sans-serif';
const box = {
  minHeight: '100vh',
  background: '#0b0f14',
  color: '#f9fafb',
  padding: 40,
  fontFamily: FONT,
  maxWidth: 520,
  overflow: 'hidden'
};
const link = {
  background: 'transparent',
  border: '1px solid #374151',
  color: '#f9fafb',
  borderRadius: 10,
  font: 'inherit',
  fontSize: 15,
  padding: '12px 22px',
  minHeight: 44,
  cursor: 'pointer',
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  marginTop: 12,
  marginRight: 10,
  overflow: 'hidden',
  maxWidth: '100%'
};

/** Login-ended screen. `stuck` = already came back from a hand-off with no session. */
export default function CritiqueLoginEnded({ stuck = false, resumeOpts, embedded = false, demoHome = null }) {
  const wrap = embedded ? { ...box, minHeight: 0, padding: 0 } : box;
  if (demoHome) {
    return (
      <div style={wrap} data-testid="mf-login-ended">
        <p>Your demo sign-in has ended. Open your invite link to continue.</p>
        <a href={demoHome} style={link}>Back to my demo</a>
      </div>
    );
  }
  if (stuck) {
    return (
      <div style={wrap} data-testid="mf-login-ended" data-stuck="1">
        <p>We couldn&apos;t restore your Academy login. This can happen in a private window or when the browser blocks the sign-in hand-off.</p>
        <p style={{ color: '#9ca3af', fontSize: 15, lineHeight: 1.5 }}>
          Open Academy login in this same browser, then start Photo Critique from your dashboard. If it still fails, email info@alanranger.com.
        </p>
        <a href={LOGIN_URL} style={link}>Academy login</a>
        <a href="mailto:info@alanranger.com?subject=Photo%20Critique%20login" style={link}>Email Alan</a>
      </div>
    );
  }
  return (
    <div style={wrap} data-testid="mf-login-ended">
      <p>Your Academy login has ended. Log in again to pick up where you left off.</p>
      <a href={critiqueHandoffHref(buildCritiqueReturnUrl(resumeOpts))} style={link}>
        Log in again
      </a>
    </div>
  );
}
