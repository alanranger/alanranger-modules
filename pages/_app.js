import '../styles/admin-globals.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { AdminSessionCacheProvider } from '../components/admin/AdminSessionCacheProvider';
import {
  beginAdminAccountSwitch,
  beginAdminHandoff,
  clearAdminHandoffAttempted,
  clearAdminSession,
  decodeSessionPayload,
  getAdminSession,
  hasAdminHandoffAttempted,
  isSessionFresh,
  markAdminHandoffAttempted,
  maybeRenewAdminSession,
} from '../lib/photo-critique/client-session';
import HandoffDebugPanel from '../components/photo-critique/HandoffDebugPanel';

function AdminAuthGate({ children }) {
  const [phase, setPhase] = useState('checking');
  const [email, setEmail] = useState(null);

  useEffect(() => {
    const session = getAdminSession();
    if (!session || !isSessionFresh(session)) {
      beginAdminHandoff();
      return undefined;
    }

    const payload = decodeSessionPayload(session);
    const attempted = hasAdminHandoffAttempted();

    // Stale non-admin token (e.g. critique test member): re-hand-off once.
    if (payload && !payload.admin) {
      if (!attempted) {
        clearAdminSession();
        markAdminHandoffAttempted();
        beginAdminHandoff();
        return undefined;
      }
      setEmail(payload.email || null);
      setPhase('forbidden');
      return undefined;
    }

    clearAdminHandoffAttempted();
    setEmail(payload?.email || null);
    setPhase('ready');
    maybeRenewAdminSession().catch(() => {});

    const onForbidden = () => {
      const again = getAdminSession();
      const p = decodeSessionPayload(again);
      setEmail(p?.email || null);
      setPhase('forbidden');
    };
    window.addEventListener('ar-admin-forbidden', onForbidden);
    return () => window.removeEventListener('ar-admin-forbidden', onForbidden);
  }, []);

  if (phase === 'forbidden') {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0e0e0e',
        color: '#f5f5f5',
        fontFamily: 'system-ui, sans-serif',
        padding: 24,
        textAlign: 'center',
      }}>
        <div>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Not an admin</h1>
          <p style={{ color: '#a3a3a3', maxWidth: 420, marginBottom: 16 }}>
            {email
              ? <>Signed in as <strong style={{ color: '#f5f5f5' }}>{email}</strong>, but this account does not have admin access.</>
              : 'You are signed in, but this account does not have admin access.'}
          </p>
          <button
            type="button"
            onClick={() => beginAdminAccountSwitch()}
            style={{
              background: '#E57200',
              color: '#111',
              border: 0,
              borderRadius: 8,
              padding: '12px 18px',
              fontWeight: 800,
              cursor: 'pointer',
              fontSize: 15,
            }}
          >
            Sign in with a different account
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'checking') {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0e0e0e',
        color: '#a3a3a3',
        fontFamily: 'system-ui, sans-serif',
      }}>
        Signing you in…
      </div>
    );
  }

  return children;
}

function App({ Component, pageProps }) {
  const router = useRouter();
  const isAdminRoute = router.pathname.startsWith('/academy/admin');

  if (isAdminRoute) {
    return (
      <AdminAuthGate>
        <AdminSessionCacheProvider>
          <HandoffDebugPanel />
          <Component {...pageProps} />
        </AdminSessionCacheProvider>
      </AdminAuthGate>
    );
  }

  return (
    <>
      <HandoffDebugPanel />
      <Component {...pageProps} />
    </>
  );
}

export default App;
