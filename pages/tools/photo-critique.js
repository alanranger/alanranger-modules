import Head from 'next/head';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import styles from '../../styles/PhotoCritique.module.css';
import { assertJpeg, prepareJpeg, putSigned } from '../../lib/photo-critique/prepare-client';
import { authHeaders, ensureSession, LOGIN_URL } from '../../lib/photo-critique/client-session';

const GENRES = ['Landscape', 'Portrait', 'Street', 'Wildlife', 'Architecture', 'Still life', 'Other'];

export default function PhotoCritiqueUploadPage() {
  const router = useRouter();
  const [intention, setIntention] = useState('');
  const [genre, setGenre] = useState('Landscape');
  const [edited, setEdited] = useState('no');
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [pct, setPct] = useState(0);
  const [eta, setEta] = useState('');
  const [alive, setAlive] = useState(true);
  const [allowance, setAllowance] = useState(null);
  const [items, setItems] = useState([]);
  const [choices, setChoices] = useState(null);
  const [pendingId, setPendingId] = useState(null);
  const [ownIntention, setOwnIntention] = useState('');
  const [loggedIn, setLoggedIn] = useState(null);

  const leftLabel = useMemo(() => {
    if (!allowance) return '';
    if (allowance.unlimited) return 'Unlimited (admin)';
    return `${allowance.left} of ${allowance.limit} left`;
  }, [allowance]);

  async function refreshList() {
    const headers = await authHeaders();
    if (!headers.Authorization) {
      setLoggedIn(false);
      return;
    }
    const res = await fetch('/api/photo-critique/list', { headers });
    if (res.status === 401) {
      setLoggedIn(false);
      return;
    }
    if (!res.ok) return;
    setLoggedIn(true);
    const data = await res.json();
    setAllowance(data.allowance);
    setItems(data.items || []);
  }

  useEffect(() => {
    ensureSession()
      .then(() => {
        if (router.isReady && router.query.session) {
          const { session: _drop, ...rest } = router.query;
          router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
        }
        return refreshList();
      })
      .catch(() => setLoggedIn(false));
  }, [router.isReady]);

  function onFile(e) {
    setError('');
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      assertJpeg(f);
      setFile(f);
    } catch (err) {
      setFile(null);
      setError(err.message);
    }
  }

  async function startCritique(extraIntention) {
    if (!file) return setError('Choose a JPG first.');
    setBusy(true);
    setError('');
    setChoices(null);
    const started = Date.now();
    const tick = setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      setAlive(s % 2 === 0);
      setEta(s < 90 ? `about ${Math.max(5, 60 - s)}s remaining` : 'still working…');
    }, 500);

    try {
      setStep('preparing');
      setPct(5);
      const prepared = await prepareJpeg(file, (_s, p) => { setStep('preparing'); setPct(Math.min(25, Math.round(p * 0.25))); });

      const headers = await authHeaders();
      if (!headers.Authorization) throw new Error('Please log in to the Academy');
      setStep('uploading');
      setPct(30);
      const intent = (extraIntention ?? intention).trim();
      const upRes = await fetch('/api/photo-critique/upload-urls', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          intention: intent || null,
          genre,
          edited: edited === 'yes'
        })
      });
      const up = await upRes.json();
      if (!upRes.ok) throw new Error(up.error || 'Upload setup failed');

      const byKind = Object.fromEntries(up.uploads.map((u) => [u.kind, u]));
      await putSigned(byKind.working.signedUrl, prepared.working, byKind.working.token);
      setPct(40);
      await putSigned(byKind.thumb.signedUrl, prepared.thumb, byKind.thumb.token);
      setPct(50);
      for (let i = 0; i < 9; i += 1) {
        const u = byKind[`crop_${i}`];
        await putSigned(u.signedUrl, prepared.crops[i], u.token);
        setPct(50 + Math.round(((i + 1) / 9) * 15));
      }

      setStep('measuring');
      setPct(70);
      setStep('critiquing');
      setPct(80);
      const runRes = await fetch('/api/photo-critique/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({ critique_id: up.critique_id })
      });
      const run = await runRes.json();
      if (!runRes.ok) throw new Error(run.error || 'Critique failed');

      setPct(100);
      setStep('done');
      if (run.status === 'awaiting_intention') {
        setPendingId(up.critique_id);
        setChoices(run.suggested_intentions || run.critique?.suggested_intentions || []);
        setBusy(false);
        clearInterval(tick);
        return;
      }
      router.push(`/tools/photo-critique/${up.critique_id}`);
    } catch (err) {
      setError(err.message || String(err));
      setStep('failed');
      setBusy(false);
    } finally {
      clearInterval(tick);
    }
  }

  async function pickIntention(text) {
    if (!pendingId || !text) return;
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/photo-critique/choose-intention', {
        method: 'POST',
        headers,
        body: JSON.stringify({ critique_id: pendingId, intention: text })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not finish critique');
      router.push(`/tools/photo-critique/${pendingId}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <Head><title>Photo Critique | Alan Ranger Academy</title></Head>
      <div className={styles.page}>
        <div className={styles.wrap}>
          <h1 className={styles.title}>Photo Critique</h1>
          <p className={styles.sub}>Upload a JPG. Preparation stays on your device. <span className={styles.allowance}>{leftLabel}</span></p>

          {loggedIn === false ? (
            <div className={styles.card}>
              <p>Please log in to the Academy to use Photo Critique.</p>
              <a className={styles.btn} href={`${LOGIN_URL}?redirect=${encodeURIComponent('https://alanranger-modules.vercel.app/tools/photo-critique')}`}>
                Log in to the Academy
              </a>
              <p className={styles.sub} style={{ marginTop: 12 }}>
                After login, open Photo Critique from the Academy dashboard so your session can be verified.
              </p>
            </div>
          ) : null}

          {loggedIn ? <div className={styles.card}>
            <label className={styles.label}>Photograph (JPG only)</label>
            <input type="file" accept=".jpg,.jpeg,image/jpeg" onChange={onFile} disabled={busy} />
            <div className={styles.row} style={{ marginTop: 12 }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <label className={styles.label}>Genre</label>
                <select className={styles.select} value={genre} onChange={(e) => setGenre(e.target.value)} disabled={busy}>
                  {GENRES.map((g) => <option key={g}>{g}</option>)}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 180 }}>
                <label className={styles.label}>Already edited?</label>
                <select className={styles.select} value={edited} onChange={(e) => setEdited(e.target.value)} disabled={busy}>
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </div>
            </div>
            <label className={styles.label}>Intention (optional)</label>
            <textarea
              className={styles.textarea}
              placeholder="What made you stop, and what did you want the viewer to notice or feel?"
              value={intention}
              onChange={(e) => setIntention(e.target.value)}
              disabled={busy}
            />
            {error ? <div className={styles.error}>{error}</div> : null}
            <div style={{ marginTop: 14 }}>
              <button className={styles.btn} disabled={busy || !file} onClick={() => startCritique()}>
                {busy ? 'Working…' : 'Start critique'}
              </button>
            </div>
            {busy || step ? (
              <div className={styles.progressWrap}>
                <div className={styles.bar}><div className={styles.fill} style={{ width: `${pct}%` }} /></div>
                <div className={styles.stepLine}>
                  {step || '…'} · {pct}% · {eta} · {alive ? 'alive' : 'working'}
                </div>
              </div>
            ) : null}
          </div> : null}

          {choices ? (
            <div className={styles.card}>
              <h2>Choose an intention</h2>
              <p className={styles.sub}>Naming what made you stop is the first skill to practise.</p>
              {choices.map((c) => (
                <button key={c} className={styles.btnGhost} style={{ display: 'block', width: '100%', marginBottom: 8, textAlign: 'left' }} disabled={busy} onClick={() => pickIntention(c)}>
                  {c}
                </button>
              ))}
              <label className={styles.label}>Or write my own</label>
              <textarea className={styles.textarea} value={ownIntention} onChange={(e) => setOwnIntention(e.target.value)} />
              <button className={styles.btn} style={{ marginTop: 10 }} disabled={busy || !ownIntention.trim()} onClick={() => pickIntention(ownIntention.trim())}>
                Continue with my intention
              </button>
            </div>
          ) : null}

          <div className={styles.card}>
            <h2>Previous critiques</h2>
            {!items.length ? <p className={styles.sub}>None yet.</p> : null}
            {items.map((it) => (
              <a key={it.id} className={styles.listItem} href={`/tools/photo-critique/${it.id}`}>
                {it.thumb_url ? <img className={styles.thumb} src={it.thumb_url} alt="" /> : <div className={styles.thumb} />}
                <div>
                  <div>{it.genre || 'Critique'} · {it.status}</div>
                  <div className={styles.sub} style={{ margin: 0 }}>{new Date(it.created_at).toLocaleString()}</div>
                </div>
              </a>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
