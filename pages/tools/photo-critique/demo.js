import Head from 'next/head';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import styles from '../../../styles/PhotoCritique.module.css';
import { BrandRow } from '../../../components/BrandLogo';
import siteUrls from '../../../lib/site-urls';
import { getStoredSession, isDemoInviteSession } from '../../../lib/photo-critique/client-session';
const { PATHS } = siteUrls;

const SEND_FAIL = "We couldn't send your code just now — please try again in a minute";

async function postOtp(body) {
  const res = await fetch('/api/photo-critique/demo-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

function OtpBoxes({ value, onChange }) {
  function apply(raw) {
    onChange(String(raw || '').replace(/\D/g, '').slice(0, 6));
  }
  return (
    <div className={styles.otpRow} role="group" aria-label="6-digit code">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <input
          key={i}
          className={styles.otpBox}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={i === 0 ? 6 : 1}
          value={value[i] || ''}
          aria-label={`Digit ${i + 1}`}
          onChange={(e) => {
            const typed = e.target.value.replace(/\D/g, '');
            if (typed.length > 1) {
              apply(typed);
              return;
            }
            const next = value.split('');
            next[i] = typed.slice(-1) || '';
            apply(next.join(''));
            if (typed && e.target.nextElementSibling) e.target.nextElementSibling.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !value[i] && e.target.previousElementSibling) {
              e.target.previousElementSibling.focus();
            }
          }}
          onPaste={(e) => {
            e.preventDefault();
            apply(e.clipboardData.getData('text'));
          }}
        />
      ))}
    </div>
  );
}

export default function CritiqueDemoSignIn() {
  const router = useRouter();
  const token = typeof router.query.invite === 'string' ? router.query.invite : '';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  function applyPeek(json) {
    setName(json.name || '');
    setEmail(json.email || '');
    if (json.otp_pending) {
      setSent(true);
      setWait(Number(json.retry_after) || 0);
    }
  }

  useEffect(() => {
    if (!router.isReady) return undefined;
    if (!token) {
      if (isDemoInviteSession()) {
        const q = new URLSearchParams({ demo: '1' });
        const pack = typeof router.query.pack === 'string' ? router.query.pack : '';
        if (pack === 'ok' || pack === 'cancelled') q.set('pack', pack);
        const n = typeof router.query.n === 'string' ? router.query.n : '';
        if (/^\d+$/.test(n)) q.set('n', n);
        const tok = getStoredSession('critique');
        if (tok) q.set('session', tok);
        router.replace(`${PATHS.CRITIQUE_TOOL}?${q}`);
      }
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const { ok, json } = await postOtp({ action: 'peek', token });
      if (cancelled) return;
      if (!ok) {
        setError(json.error || 'This invite is not valid.');
        return;
      }
      applyPeek(json);
    })();
    return () => { cancelled = true; };
  }, [router.isReady, token, router.query.pack, router.query.n]);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode() {
    setBusy(true);
    setError('');
    try {
      const { ok, json } = await postOtp({ action: 'send', token, email });
      if (ok || json.otp_pending) {
        setSent(true);
        setWait(Number(json.retry_after) || 60);
        return;
      }
      throw new Error(json.error || SEND_FAIL);
    } catch (e) {
      try {
        const peek = await postOtp({ action: 'peek', token });
        if (peek.json && peek.json.otp_pending) {
          applyPeek(peek.json);
          return;
        }
      } catch (_e) { /* stay on the fail copy */ }
      setError(e.message || SEND_FAIL);
    } finally {
      setBusy(false);
    }
  }

  async function continueSignIn(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { ok, json } = await postOtp({ action: 'verify', token, email, code });
      if (!ok) throw new Error(json.error || 'Could not sign in');
      const parent = typeof router.query.parent === 'string' ? router.query.parent : '';
      const next = typeof router.query.next === 'string' ? router.query.next : '';
      if (next) {
        const abs = next.startsWith('http') ? next : `${siteUrls.APP_ORIGIN}${next.startsWith('/') ? next : `/${next}`}`;
        if (siteUrls.isAllowedAppReturn(abs)) {
          const u = new URL(abs);
          u.searchParams.set('session', json.session);
          u.searchParams.set('demo', '1');
          if (parent) u.searchParams.set('parent', parent);
          router.replace(u.pathname + u.search);
          return;
        }
      }
      const query = { session: json.session, demo: '1' };
      if (parent) query.parent = parent;
      router.replace({ pathname: PATHS.CRITIQUE_TOOL, query });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const first = (name || '').trim().split(/\s+/).filter(Boolean)[0];
  const heading = first ? `Welcome, ${first}` : 'Welcome';

  return (
    <>
      <Head><title>Photo critique demo | Alan Ranger</title></Head>
      <div className={styles.page}>
        <div className={styles.wrap} style={{ maxWidth: 420 }}>
          <BrandRow size="upload" spaced>
            <h1 className={styles.title}>{heading}</h1>
          </BrandRow>
          <div className={`${styles.card}${error ? '' : ` ${styles.activePulse}`}`}>
            <form onSubmit={continueSignIn}>
              <label className={styles.label} htmlFor="demo-email">Email</label>
              <input id="demo-email" className={styles.input} value={email} readOnly />
              <p className={styles.hint}>
                {sent
                  ? "We've emailed you a 6-digit code. It can take a minute. If it hasn't arrived, check your spam or junk folder."
                  : 'We will email you a 6-digit code.'}
              </p>
              {sent ? <OtpBoxes value={code} onChange={setCode} /> : null}
              {error ? <p className={styles.error}>{error}</p> : null}
              {!sent ? (
                <button type="button" className={styles.btn} disabled={busy || !email} onClick={sendCode}>
                  {busy ? 'Sending…' : 'Email me a code'}
                </button>
              ) : (
                <>
                  <button type="submit" className={styles.btn} disabled={busy || code.length !== 6}>
                    Continue
                  </button>
                  <button
                    type="button"
                    className={styles.resendLink}
                    disabled={busy || wait > 0}
                    onClick={sendCode}
                  >
                    {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
                  </button>
                </>
              )}
              <p className={styles.hint}>No password, no card, no newsletter.</p>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
