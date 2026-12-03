import Head from 'next/head';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import styles from '../../../styles/PhotoCritique.module.css';
import { authHeaders, ensureSession, LOGIN_URL } from '../../../lib/photo-critique/client-session';

function Tag({ tags }) {
  if (!tags) return null;
  return (
    <div className={styles.tags}>
      <span className={styles.tag}>Q: {tags.question}</span>
      <span className={styles.tag}>{tags.judgement_area}</span>
    </div>
  );
}

export default function PhotoCritiqueDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showCrops, setShowCrops] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!router.isReady) return;
    if (router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        await ensureSession();
        const headers = await authHeaders();
        if (!headers.Authorization) {
          setError('Please log in to the Academy');
          return;
        }
        const res = await fetch(`/api/photo-critique/${id}`, { headers });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load');
        setData(json);
        setFeedback(json.critique?.member_feedback || '');
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [id]);

  async function sendFeedback(value) {
    const headers = await authHeaders();
    const res = await fetch(`/api/photo-critique/${id}/feedback`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ member_feedback: value })
    });
    if (res.ok) setFeedback(value);
  }

  if (error) {
    return (
      <div className={styles.page}>
        <div className={styles.wrap}>
          <p className={styles.error}>{error}</p>
          {error.includes('log in') ? (
            <a className={styles.btn} href={LOGIN_URL}>Log in to the Academy</a>
          ) : null}
        </div>
      </div>
    );
  }
  if (!data) {
    return <div className={styles.page}><div className={styles.wrap}><p className={styles.sub}>Loading…</p></div></div>;
  }

  const c = data.critique?.critique || {};
  const images = data.images || {};
  const thumb = images.thumb || images.working;

  return (
    <>
      <Head><title>{c.title || 'Critique'} | Alan Ranger Academy</title></Head>
      <div className={styles.page}>
        <div className={styles.wrap}>
          <div className={styles.card} style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            {thumb ? <img className={styles.thumb} style={{ width: 96, height: 96 }} src={thumb} alt="" /> : null}
            <div>
              <h1 className={styles.title} style={{ marginBottom: 4 }}>{c.title || 'Your critique'}</h1>
              <p className={styles.sub} style={{ margin: 0 }}>
                See → Feel → Technique. Technique serves the feeling; it is never the purpose.
              </p>
            </div>
          </div>

          <div className={styles.card}>
            <h2>At a glance</h2>
            <div className={styles.glance}>
              {['see', 'feel', 'technique'].map((k) => {
                const st = c.at_a_glance?.[k] || {};
                return (
                  <a key={k} className={styles.glanceCard} href={`#stage-${k}`}>
                    <strong>{k.toUpperCase()} {st.status === 'ok' ? '✓' : '!'}</strong>
                    <div>{st.sentence}</div>
                    <div className={styles.sub} style={{ margin: '8px 0 0' }}>Steps {st.step_range}</div>
                  </a>
                );
              })}
            </div>
          </div>

          <div className={styles.card} id="stage-see">
            <div className={styles.stage}>
              <h2>SEE</h2>
              <div className={styles.stepBlock}>
                <strong>1. What you were after</strong>
                <p>{c.step1?.body}</p>
                {c.step1?.why_it_matters ? <p><em>Why it matters:</em> {c.step1.why_it_matters}</p> : null}
                {c.step1?.lesson_link?.url ? (
                  <p><a href={c.step1.lesson_link.url} target="_blank" rel="noreferrer">{c.step1.lesson_link.title || 'Lesson'}</a></p>
                ) : null}
                <Tag tags={c.step1?.tags} />
              </div>
              <div className={styles.stepBlock}>
                <strong>2. Where the eye goes</strong>
                <p>{c.step2?.body}</p>
                {c.step2?.why_it_matters ? <p><em>Why it matters:</em> {c.step2.why_it_matters}</p> : null}
                {c.step2?.lesson_link?.url ? (
                  <p><a href={c.step2.lesson_link.url} target="_blank" rel="noreferrer">{c.step2.lesson_link.title || 'Lesson'}</a></p>
                ) : null}
                <Tag tags={c.step2?.tags} />
              </div>
            </div>
          </div>

          <div className={styles.card} id="stage-feel">
            <div className={styles.stage}>
              <h2>FEEL</h2>
              <div className={styles.stepBlock}>
                <strong>3. What&apos;s working</strong>
                <p>{c.step3?.body}</p>
                {c.step3?.why_it_matters ? <p><em>Why it matters:</em> {c.step3.why_it_matters}</p> : null}
                {c.step3?.lesson_link?.url ? (
                  <p><a href={c.step3.lesson_link.url} target="_blank" rel="noreferrer">{c.step3.lesson_link.title || 'Lesson'}</a></p>
                ) : null}
                <Tag tags={c.step3?.tags} />
              </div>
              <div className={`${styles.stepBlock} ${styles.highlight}`}>
                <strong>4. The one thing holding it back</strong>
                <p>{c.step4?.body}</p>
                {c.step4?.why_it_matters ? <p><em>Why it matters:</em> {c.step4.why_it_matters}</p> : null}
                {c.step4?.lesson_link?.url ? (
                  <p><a href={c.step4.lesson_link.url} target="_blank" rel="noreferrer">{c.step4.lesson_link.title || 'Lesson'}</a></p>
                ) : null}
                <Tag tags={c.step4?.tags} />
              </div>
            </div>
          </div>

          <div className={styles.card} id="stage-technique">
            <div className={styles.stage}>
              <h2>TECHNIQUE</h2>
              <strong>Technique check</strong>
              <ul>
                {(c.technique_lines || []).map((line, i) => (
                  <li key={i} className={line.ok ? styles.techOk : styles.techBad}>
                    {line.ok ? '✓' : '!'} {line.text}
                  </li>
                ))}
              </ul>
              <button className={styles.btnGhost} onClick={() => setShowCrops((v) => !v)}>
                {showCrops ? 'Hide' : 'Show'} 100% crops
              </button>
              {showCrops ? (
                <div className={styles.cropGrid}>
                  {Array.from({ length: 9 }, (_, i) => images[`crop_${i}`]).filter(Boolean).map((src, i) => (
                    <img key={i} src={src} alt={`crop ${i + 1}`} />
                  ))}
                </div>
              ) : null}
              <div className={styles.stepBlock} style={{ marginTop: 16 }}>
                <strong>5. Improve this photograph</strong>
                <ol>{(c.edits || []).map((e, i) => <li key={i}>{e}</li>)}</ol>
              </div>
              <div className={styles.stepBlock}>
                <strong>Next time you shoot</strong>
                <p>{c.next_time_habit}</p>
              </div>
            </div>
          </div>

          <div className={styles.card}>
            <h2>What to take away</h2>
            <div className={styles.grid2}>
              {(c.four_questions || []).map((q, i) => (
                <div key={i} className={styles.stepBlock}>
                  <strong>{q.question}</strong>
                  <p>{q.answer}</p>
                  <a href={`#stage-${q.step <= 2 ? 'see' : q.step <= 4 ? 'feel' : 'technique'}`}>→ Step {q.step}</a>
                </div>
              ))}
            </div>
            <div className={styles.grid2} style={{ marginTop: 12 }}>
              {(c.judgement_areas || []).map((j, i) => (
                <div key={i} className={styles.stepBlock}>
                  <strong>{j.area} {j.status === 'ok' ? '✓' : '!'}</strong>
                  <p>{j.question}</p>
                  <p>{j.answer}</p>
                  <a href={`#stage-${j.step <= 2 ? 'see' : j.step <= 4 ? 'feel' : 'technique'}`}>→ Step {j.step}</a>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.actions}>
              <span>Was this useful?</span>
              {[['yes', 'Yes'], ['partly', 'Partly'], ['not_really', 'Not really']].map(([v, label]) => (
                <button key={v} className={feedback === v ? styles.btn : styles.btnGhost} onClick={() => sendFeedback(v)}>{label}</button>
              ))}
              <a className={styles.btnGhost} href={`/tools/photo-critique?parent=${id}`}>Upload my re-edit</a>
              <a className={styles.btnGhost} href="#">Book a 1-2-1</a>
              <button className={styles.btnGhost} onClick={() => window.print()}>Download as PDF</button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
