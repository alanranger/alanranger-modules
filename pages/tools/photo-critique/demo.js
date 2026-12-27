import Head from 'next/head';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import styles from '../../../styles/PhotoCritique.module.css';
import { BrandRow } from '../../../components/BrandLogo';
import siteUrls from '../../../lib/site-urls';
const { PATHS } = siteUrls;

export default function CritiqueDemoSignIn() {
  const router = useRouter();
  const token = typeof router.query.invite === 'string' ? router.query.invite : '';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!router.isReady || !token) return undefined;
    let cancelled = false;
    (async () => {
      const res = await fetch('/api/photo-critique/demo-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'peek', token })
      });
      const json = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (!res.ok) {
        setError(json.error || 'This invite is not valid.');
        return;
      }
      setName(json.name || '');
      setEmail(json.email || '');
    })();
    return () => { cancelled = true; };
  }, [router.isReady, token]);

  async function sendCode() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/photo-critique/demo-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send', token, email })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not send code');
      setSent(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function continueSignIn(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/photo-critique/demo-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', token, email, code })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not sign in');
      router.replace({ pathname: PATHS.CRITIQUE_TOOL, query: { session: json.session, demo: '1' } });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const first = name.split(/\s+/)[0] || 'there';

  return (
    <>
      <Head><title>Photo critique demo | Alan Ranger</title></Head>
      <div className={styles.page}>
        <div className={styles.wrap} style={{ maxWidth: 420 }}>
          <BrandRow size="upload" spaced>
            <h1 className={styles.title}>Welcome, {first}</h1>
          </BrandRow>
          <form onSubmit={continueSignIn}>
            <input className={styles.input} value={email} readOnly aria-label="Email" />
            <p className={styles.hint}>
              {sent ? "We've emailed you a 6-digit code." : 'We will email you a 6-digit code.'}
            </p>
            {sent ? (
              <input
                className={styles.input}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(ev) => setCode(ev.target.value.replace(/\D/g, '').slice(0, 6))}
                aria-label="6-digit code"
                placeholder="6-digit code"
              />
            ) : null}
            {error ? <p className={styles.error}>{error}</p> : null}
            {!sent ? (
              <button type="button" className={styles.btn} disabled={busy || !email} onClick={sendCode}>
                Email me a code
              </button>
            ) : (
              <button type="submit" className={styles.btn} disabled={busy || code.length !== 6}>
                Continue
              </button>
            )}
            <p className={styles.hint}>No password, no card, no newsletter. Someone else opening a forwarded link can&apos;t get past this step.</p>
          </form>
        </div>
      </div>
    </>
  );
}
