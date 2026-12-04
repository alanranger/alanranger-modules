import '../styles/admin-globals.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { AdminSessionCacheProvider } from '../components/admin/AdminSessionCacheProvider';
import {
  beginAdminHandoff,
  getStoredSession,
  isSessionFresh,
} from '../lib/photo-critique/client-session';

function AdminAuthGate({ children }) {
  const [phase, setPhase] = useState('checking');

  useEffect(() => {
    const session = getStoredSession();
    if (!session || !isSessionFresh(session)) {
      beginAdminHandoff();
      return undefined;
    }
    setPhase('ready');
    const onForbidden = () => setPhase('forbidden');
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
          <p style={{ color: '#a3a3a3', maxWidth: 420 }}>
            You are signed in, but this account does not have admin access.
          </p>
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
          <Component {...pageProps} />
        </AdminSessionCacheProvider>
      </AdminAuthGate>
    );
  }

  return <Component {...pageProps} />;
}

export default App;
