import Head from 'next/head';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import styles from '../../styles/PhotoCritique.module.css';
import { assertJpeg, prepareJpeg, putSigned } from '../../lib/photo-critique/prepare-client';
import { authHeaders, ensureSession, LOGIN_URL } from '../../lib/photo-critique/client-session';

const GENRES = [
  'Landscape',
  'Wildlife',
  'Street',
  'Portrait',
  'Still life',
  'Macro',
  'Architecture',
  'Long exposure',
  'Black & white',
  'Competition brief',
  'Other'
];

const STEP_LABELS = {
  preparing: 'Preparing your photo',
  uploading: 'Uploading securely',
  measuring: 'Measuring the image',
  critiquing: 'Writing the critique',
  done: 'Done',
  failed: 'Failed'
};

const TYPICAL_SECONDS = 55;

export default function PhotoCritiqueUploadPage() {
  const router = useRouter();
  const [intention, setIntention] = useState('');
  const [genre, setGenre] = useState('');
  const [edited, setEdited] = useState('no');
  const [file, setFile] = useState(null);
  const [critiqueId, setCritiqueId] = useState(null);
  const [thumbUrl, setThumbUrl] = useState('');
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
  const [retryId, setRetryId] = useState(null);
  const [ownIntention, setOwnIntention] = useState('');
  const [loggedIn, setLoggedIn] = useState(null);
  const lastProgress = useRef(Date.now());
  const thumbObj = useRef(null);

  const leftLabel = useMemo(() => {
    if (!allowance) return '';
    if (allowance.unlimited) return 'Unlimited (admin)';
    return `${allowance.left} of ${allowance.limit} left`;
  }, [allowance]);

  const uploaded = !!critiqueId;
  const canUpload = !!file && !busy && !uploaded;
  const canStart = uploaded && !busy;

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

  useEffect(() => () => {
    if (thumbObj.current) URL.revokeObjectURL(thumbObj.current);
  }, []);

  function bumpProgress(nextStep, nextPct) {
    setStep(nextStep);
    setPct(nextPct);
    lastProgress.current = Date.now();
    setAlive(true);
  }

  function onFile(e) {
    setError('');
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      assertJpeg(f);
      setFile(f);
      setCritiqueId(null);
      setRetryId(null);
      if (thumbObj.current) URL.revokeObjectURL(thumbObj.current);
      thumbObj.current = null;
      setThumbUrl('');
    } catch (err) {
      setFile(null);
      setError(err.message);
    }
  }

  function startEtaTick() {
    const started = Date.now();
    lastProgress.current = Date.now();
    return setInterval(() => {
      const elapsed = Math.round((Date.now() - started) / 1000);
      const left = Math.max(5, TYPICAL_SECONDS - elapsed);
      setEta(elapsed < TYPICAL_SECONDS + 30 ? `about ${left} seconds left` : 'still finishing…');
      setAlive(Date.now() - lastProgress.current < 20000);
    }, 500);
  }

  async function runPipeline(id, headers, tick, meta) {
    bumpProgress('measuring', 70);
    bumpProgress('critiquing', 80);
    const runRes = await fetch('/api/photo-critique/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        critique_id: id,
        intention: meta?.intention,
        genre: meta?.genre,
        edited: meta?.edited
      })
    });
    const run = await runRes.json();
    if (!runRes.ok) {
      setRetryId(id);
      throw new Error(run.error || 'Critique failed');
    }
    bumpProgress('done', 100);
    if (run.status === 'awaiting_intention') {
      setPendingId(id);
      setChoices(run.suggested_intentions || run.critique?.suggested_intentions || []);
      setRetryId(null);
      setBusy(false);
      clearInterval(tick);
      return;
    }
    setRetryId(null);
    router.push(`/tools/photo-critique/${id}`);
  }

  async function uploadPhoto() {
    if (!file) return setError('Choose a JPG first.');
    if (uploaded) return;
    setBusy(true);
    setError('');
    const tick = startEtaTick();
    try {
      bumpProgress('preparing', 5);
      const prepared = await prepareJpeg(file, (_s, p) => {
        bumpProgress('preparing', Math.min(25, Math.round(p * 0.25)));
      });
      const headers = await authHeaders();
      if (!headers.Authorization) throw new Error('Please log in to the Academy');
      bumpProgress('uploading', 30);
      const upRes = await fetch('/api/photo-critique/upload-urls', {
        method: 'POST',
        headers,
        body: JSON.stringify({ edited: edited === 'yes' })
      });
      const up = await upRes.json();
      if (!upRes.ok) throw new Error(up.error || 'Upload setup failed');

      const byKind = Object.fromEntries(up.uploads.map((u) => [u.kind, u]));
      await putSigned(byKind.working.signedUrl, prepared.working, byKind.working.token);
      bumpProgress('uploading', 40);
      await putSigned(byKind.thumb.signedUrl, prepared.thumb, byKind.thumb.token);
      bumpProgress('uploading', 50);
      for (let i = 0; i < 9; i += 1) {
        const u = byKind[`crop_${i}`];
        await putSigned(u.signedUrl, prepared.crops[i], u.token);
        bumpProgress('uploading', 50 + Math.round(((i + 1) / 9) * 40));
      }

      if (thumbObj.current) URL.revokeObjectURL(thumbObj.current);
      thumbObj.current = URL.createObjectURL(prepared.thumb);
      setThumbUrl(thumbObj.current);
      setCritiqueId(up.critique_id);
      setRetryId(null);
      bumpProgress('done', 100);
      setEta('');
      await refreshList();
    } catch (err) {
      setError(err.message || String(err));
      bumpProgress('failed', pct);
    } finally {
      clearInterval(tick);
      setBusy(false);
    }
  }

  async function startCritique() {
    if (!critiqueId) return setError('Upload your photo first.');
    setBusy(true);
    setError('');
    setChoices(null);
    const tick = startEtaTick();
    try {
      const headers = await authHeaders();
      if (!headers.Authorization) throw new Error('Please log in to the Academy');
      await runPipeline(critiqueId, headers, tick, {
        intention: intention.trim() || null,
        genre: genre || null,
        edited: edited === 'yes'
      });
    } catch (err) {
      setError(err.message || String(err));
      bumpProgress('failed', pct);
      setBusy(false);
    } finally {
      clearInterval(tick);
    }
  }

  async function tryAgain() {
    if (!retryId) return;
    setBusy(true);
    setError('');
    const tick = startEtaTick();
    try {
      const headers = await authHeaders();
      await runPipeline(retryId, headers, tick, {
        intention: intention.trim() || null,
        genre: genre || null,
        edited: edited === 'yes'
      });
    } catch (err) {
      setError(err.message || String(err));
      bumpProgress('failed', pct);
      setBusy(false);
    } finally {
      clearInterval(tick);
    }
  }

  async function pickIntention(text) {
    if (!pendingId || !text) return;
    setBusy(true);
    setError('');
    bumpProgress('critiquing', 85);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/photo-critique/choose-intention', {
        method: 'POST',
        headers,
        body: JSON.stringify({ critique_id: pendingId, intention: text })
      });
      const data = await res.json();
      if (!res.ok) {
        setRetryId(pendingId);
        throw new Error(data.error || 'Could not finish critique');
      }
      bumpProgress('done', 100);
      router.push(`/tools/photo-critique/${pendingId}`);
    } catch (err) {
      setError(err.message);
      bumpProgress('failed', pct);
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
            </div>
          ) : null}

          {loggedIn ? <div className={styles.card}>
            <label className={styles.label}>Step 1: Choose your photo (JPG only)</label>
            <input type="file" accept=".jpg,.jpeg,image/jpeg" onChange={onFile} disabled={busy} />
            {!file ? <p className={styles.hint}>Choose a JPG to continue.</p> : null}

            <div className={!file || busy ? styles.dimmed : undefined} style={{ marginTop: 16 }}>
              <label className={styles.label}>Step 2: Upload</label>
              <button className={styles.btn} disabled={!canUpload} onClick={() => uploadPhoto()}>
                {busy && !uploaded ? 'Uploading…' : uploaded ? 'Uploaded' : 'Upload photo'}
              </button>
              {!file ? <p className={styles.hint}>Choose your photo first.</p> : null}
              {file && !uploaded && !busy ? <p className={styles.hint}>Upload before setting intention or starting.</p> : null}
              {thumbUrl ? <img className={styles.uploadThumb} src={thumbUrl} alt="Uploaded preview" /> : null}
              {(busy && !uploaded) || (step && !uploaded) ? (
                <div className={styles.progressWrap}>
                  <div className={styles.bar}><div className={styles.fill} style={{ width: `${pct}%` }} /></div>
                  <div className={styles.stepLine}>
                    {STEP_LABELS[step] || step || '…'} · {pct}% · {eta || '…'} · {alive ? 'alive' : 'stalled'}
                  </div>
                </div>
              ) : null}
            </div>

            <div className={!uploaded || busy ? styles.dimmed : undefined} style={{ marginTop: 16 }}>
              <label className={styles.label}>Step 3: Your intention (optional)</label>
              <textarea
                className={styles.textarea}
                placeholder="What made you stop, and what did you want the viewer to notice or feel?"
                value={intention}
                onChange={(e) => setIntention(e.target.value)}
                disabled={!uploaded || busy}
              />
              <div className={styles.row} style={{ marginTop: 12 }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <label className={styles.label}>Genre (optional)</label>
                  <select className={styles.select} value={genre} onChange={(e) => setGenre(e.target.value)} disabled={!uploaded || busy}>
                    <option value="">Not sure / let the critique decide</option>
                    {GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <label className={styles.label}>Already edited?</label>
                  <select className={styles.select} value={edited} onChange={(e) => setEdited(e.target.value)} disabled={!uploaded || busy}>
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </div>
              </div>
              {!uploaded ? <p className={styles.hint}>Upload your photo first.</p> : null}
            </div>

            {error ? <div className={styles.error}>{error}</div> : null}

            <div className={!uploaded || busy ? styles.dimmed : undefined} style={{ marginTop: 14, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className={styles.btn} disabled={!canStart} onClick={() => startCritique()}>
                {busy && uploaded ? 'Working…' : 'Step 4: Start critique'}
              </button>
              {retryId && !busy ? (
                <button className={styles.btnGhost} onClick={() => tryAgain()}>
                  Try again
                </button>
              ) : null}
              {!uploaded ? <p className={styles.hint}>Upload your photo first.</p> : null}
            </div>

            {busy && uploaded ? (
              <div className={styles.progressWrap}>
                <div className={styles.bar}><div className={styles.fill} style={{ width: `${pct}%` }} /></div>
                <div className={styles.stepLine}>
                  {STEP_LABELS[step] || step || '…'} · {pct}% · {eta || '…'} · {alive ? 'alive' : 'stalled'}
                  {step === 'done' ? ' · success' : ''}
                  {step === 'failed' ? ' · failure' : ''}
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
