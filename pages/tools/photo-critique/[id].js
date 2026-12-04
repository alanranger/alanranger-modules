import Head from 'next/head';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { authHeaders, ensureSession, LOGIN_URL } from '../../../lib/photo-critique/client-session';
import {
  FOUR_QUESTIONS,
  JUDGEMENT_AREAS,
  GLANCE_META,
  shortText,
  glanceVerdict,
  judgementVerdict,
  lessonLabel
} from '../../../lib/photo-critique/result-framework';

const ORANGE = '#ff8c42';
const ORANGE_DK = '#E57200';
const chip = { border: '1px solid #374151', borderRadius: 999, padding: '2px 10px', color: '#cbd5e1' };
const chipMain = { border: `1px solid ${ORANGE_DK}`, borderRadius: 999, padding: '2px 10px', color: ORANGE };
const outlineBtn = {
  background: 'transparent', border: '1px solid #374151', color: '#f9fafb', borderRadius: 10,
  font: 'inherit', fontSize: 15, padding: '12px 22px', minHeight: 44, cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center'
};
const outlineBtnSm = { ...outlineBtn, borderRadius: 8, fontSize: 14, padding: '10px 18px' };

function WhyLesson({ why, link }) {
  if (!why && !link?.url) return null;
  const label = lessonLabel(link);
  return (
    <p style={{ margin: 0, fontSize: 14, color: '#cbd5e1' }}>
      <strong style={{ color: '#f9fafb' }}>Why it matters:</strong> {why || ''}
      {link?.url ? (
        <>
          {' '}
          <a href={link.url} target="_blank" rel="noreferrer" style={{ color: ORANGE, textDecoration: 'none' }}>{label}</a>
        </>
      ) : null}
    </p>
  );
}

function TagRow({ tags, mainIssue }) {
  if (!tags) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
      {tags.question ? <span style={chip}>Alan&apos;s question: {tags.question}</span> : null}
      {tags.judgement_area ? (
        <span style={mainIssue ? chipMain : chip}>{tags.judgement_area}</span>
      ) : null}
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
      <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', padding: 40 }}>
        <p style={{ color: '#f87171' }}>{error}</p>
        {error.includes('log in') ? <a href={LOGIN_URL} style={{ color: ORANGE }}>Log in to the Academy</a> : null}
      </div>
    );
  }
  if (!data) {
    return (
      <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#9ca3af', padding: 40 }}>Loading…</div>
    );
  }

  const row = data.critique || {};
  const c = row.critique || {};
  const images = data.images || {};
  const photo = images.working || images.thumb;
  const dateLabel = row.created_at
    ? new Date(row.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  const fq = c.four_questions || [];
  const ja = c.judgement_areas || [];
  const fqByStep = (step) => fq.find((q) => Number(q.step) === step) || fq[step - 1] || {};
  const jaPick = (pred, fallback) => ja.find(pred) || ja[fallback] || {};
  const intention = row.intention || '';
  const takeawayQs = [
    { ...FOUR_QUESTIONS[0], answer: shortText(fqByStep(1).answer || intention, 90) },
    { ...FOUR_QUESTIONS[1], answer: shortText(fqByStep(2).answer, 90) },
    { ...FOUR_QUESTIONS[2], answer: shortText(fqByStep(5).answer || (c.edits || []).slice(0, 2).join('; '), 90) },
    { ...FOUR_QUESTIONS[3], answer: shortText(fqByStep(4).answer, 90) }
  ];
  const takeawayJa = [
    { ...JUDGEMENT_AREAS[0], raw: jaPick((j) => /purpose|feeling/i.test(j.area || ''), 2) },
    { ...JUDGEMENT_AREAS[1], raw: jaPick((j) => /attention|structure|edge/i.test(j.area || ''), 1) },
    { ...JUDGEMENT_AREAS[2], raw: jaPick((j) => /relation|evidence/i.test(j.area || ''), 2) },
    { ...JUDGEMENT_AREAS[3], raw: jaPick((j) => /review|refin|improve|technical/i.test(j.area || ''), 0) }
  ];
  // Prefer Evidence as Purpose when named that way in older rows
  if (/evidence/i.test(ja[2]?.area || '')) takeawayJa[0].raw = ja[2];
  if (/technical/i.test(ja[0]?.area || '')) takeawayJa[3].raw = ja[0];

  return (
    <>
      <Head>
        <title>{c.title || 'Critique'} | Alan Ranger Academy</title>
        <style>{`
          html,body{margin:0;background:#0b0f14}
          a{color:${ORANGE};text-decoration:none}a:hover{color:${ORANGE_DK}}
          button{font:inherit}
          @media (max-width:700px){
            .ar-pc-glance{grid-template-columns:1fr !important}
            .ar-pc-glance a{border-right:0 !important;border-bottom:1px solid #1f2937}
            .ar-pc-tech{grid-template-columns:1fr !important}
            .ar-pc-take{grid-template-columns:1fr !important}
            .ar-pc-hero-img{width:100% !important;height:auto !important;aspect-ratio:1}
          }
        `}</style>
      </Head>
      <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", padding: '40px 24px', boxSizing: 'border-box' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24, fontSize: 15, lineHeight: 1.6, color: '#e5e7eb' }}>
          <a href="/tools/photo-critique" style={{ fontSize: 14, textDecoration: 'none', color: ORANGE }}>← New critique</a>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
            {photo ? (
              <img className="ar-pc-hero-img" src={photo} alt="" style={{ width: 340, maxWidth: '100%', height: 340, objectFit: 'cover', borderRadius: 12, flex: '0 0 auto' }} />
            ) : (
              <div style={{ flex: '1 1 340px', aspectRatio: '1', background: '#1f2937', borderRadius: 12 }} />
            )}
            <div style={{ flex: '1 1 400px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 13, letterSpacing: '0.08em', textTransform: 'uppercase', color: ORANGE, fontWeight: 600 }}>
                Your critique · {dateLabel}
              </p>
              <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.2, fontWeight: 700, color: '#f9fafb' }}>{c.title || 'Your critique'}</h1>
              <p style={{ margin: 0, color: '#cbd5e1' }}>
                Alan judges every photograph in three stages, in this order: what you{' '}
                <strong style={{ color: ORANGE }}>saw</strong>, whether that{' '}
                <strong style={{ color: ORANGE }}>feeling</strong> reaches the viewer, and whether the{' '}
                <strong style={{ color: ORANGE }}>technique</strong> helps or gets in the way. Read down the page.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p style={{ margin: 0, fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9ca3af', fontWeight: 700 }}>At a glance</p>
            <div className="ar-pc-glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
              {['see', 'feel', 'technique'].map((k, i) => {
                const st = c.at_a_glance?.[k] || {};
                const meta = GLANCE_META[k];
                const v = glanceVerdict(k, st);
                return (
                  <a
                    key={k}
                    href={meta.href}
                    style={{
                      padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 6,
                      borderRight: i < 2 ? '1px solid #1f2937' : undefined, textDecoration: 'none', color: '#e5e7eb'
                    }}
                  >
                    <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                      {meta.title}{meta.arrow ? <span style={{ color: '#6b7280', fontWeight: 400 }}> →</span> : null}
                    </span>
                    <span style={{ fontSize: 13, color: '#9ca3af' }}>{meta.sub}</span>
                    <span>{shortText(st.sentence, 120)}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: v.color }}>{v.icon} {v.label} · {meta.steps}</span>
                  </a>
                );
              })}
            </div>
          </div>

          <p style={{ margin: '8px 0 0', fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9ca3af', fontWeight: 700 }}>Your review, step by step</p>

          <section id="see" style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ background: '#161f2e', borderBottom: '1px solid #1f2937', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                SEE <span style={{ fontSize: 15, fontWeight: 400, letterSpacing: 0, color: '#cbd5e1' }}>· {GLANCE_META.see.stageSub}</span>
              </h2>
              {(() => {
                const v = glanceVerdict('see', c.at_a_glance?.see);
                return <span style={{ fontSize: 14, fontWeight: 700, color: v.color }}>{v.icon} {v.label}: {shortText(c.at_a_glance?.see?.sentence, 80)}</span>;
              })()}
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div id="step1" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: '#f9fafb' }}>1. What you were after</h3>
                <p style={{ margin: 0 }}>
                  {intention ? `"${intention}"` : null}
                  {intention && c.step1?.body ? ' ' : null}
                  {c.step1?.body || ''}
                </p>
                <WhyLesson why={c.step1?.why_it_matters} link={c.step1?.lesson_link} />
                <TagRow tags={c.step1?.tags || { question: 'What matters to you?' }} />
              </div>
              <div id="step2" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: '#f9fafb' }}>2. Where the eye goes</h3>
                <p style={{ margin: 0 }}>{c.step2?.body}</p>
                <WhyLesson why={c.step2?.why_it_matters} link={c.step2?.lesson_link} />
                <TagRow tags={c.step2?.tags} />
              </div>
            </div>
          </section>

          <section id="feel" style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ background: '#161f2e', borderBottom: '1px solid #1f2937', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                FEEL <span style={{ fontSize: 15, fontWeight: 400, letterSpacing: 0, color: '#cbd5e1' }}>· {GLANCE_META.feel.stageSub}</span>
              </h2>
              {(() => {
                const v = glanceVerdict('feel', c.at_a_glance?.feel);
                return <span style={{ fontSize: 14, fontWeight: 700, color: v.color }}>{v.icon} {v.label}: {shortText(c.at_a_glance?.feel?.sentence, 80)}</span>;
              })()}
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div id="step3" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: '#f9fafb' }}>3. What&apos;s working</h3>
                <p style={{ margin: 0 }}>{c.step3?.body}</p>
                <WhyLesson why={c.step3?.why_it_matters} link={c.step3?.lesson_link} />
                <TagRow tags={c.step3?.tags} />
              </div>
              <div id="step4" style={{ display: 'flex', flexDirection: 'column', gap: 8, background: '#0b0f14', border: `1px solid ${ORANGE_DK}`, borderRadius: 10, padding: 16 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: ORANGE }}>4. The one thing holding it back</h3>
                <p style={{ margin: 0 }}>{c.step4?.body}</p>
                <WhyLesson why={c.step4?.why_it_matters} link={c.step4?.lesson_link} />
                <TagRow tags={c.step4?.tags} mainIssue />
              </div>
            </div>
          </section>

          <section id="technique" style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ background: '#161f2e', borderBottom: '1px solid #1f2937', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                TECHNIQUE <span style={{ fontSize: 15, fontWeight: 400, letterSpacing: 0, color: '#cbd5e1' }}>· {GLANCE_META.technique.stageSub}</span>
              </h2>
              {(() => {
                const v = glanceVerdict('technique', c.at_a_glance?.technique);
                return <span style={{ fontSize: 14, fontWeight: 700, color: v.color }}>{v.icon} {v.label}: {shortText(c.at_a_glance?.technique?.sentence, 80)}</span>;
              })()}
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: '#f9fafb' }}>Technique check</h3>
                <ul className="ar-pc-tech" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px 20px', fontSize: 14, color: '#cbd5e1' }}>
                  {(c.technique_lines || []).map((line, i) => (
                    <li key={i} style={{ display: 'flex', gap: 10 }}>
                      <span style={{ color: line.ok ? '#10b981' : '#fbbf24', fontWeight: 700 }}>{line.ok ? '✓' : '!'}</span>
                      <span style={{ color: '#cbd5e1' }}>{shortText(line.text, 70)}</span>
                    </li>
                  ))}
                </ul>
                <details style={{ fontSize: 13, color: '#9ca3af' }} open={showCrops} onToggle={(e) => setShowCrops(e.target.open)}>
                  <summary style={{ cursor: 'pointer', color: '#cbd5e1' }}>▾ See the 100% detail crops we checked</summary>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 96px)', gap: 6, marginTop: 10 }}>
                    {Array.from({ length: 9 }, (_, i) => images[`crop_${i}`]).filter(Boolean).map((src, i) => (
                      <img key={i} src={src} alt="" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 4 }} />
                    ))}
                  </div>
                </details>
              </div>

              <div id="step5" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: '#f9fafb' }}>5. Improve this photograph: edits, in order</h3>
                <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(c.edits || []).map((e, i) => <li key={i}>{e}</li>)}
                </ol>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                  <span style={chip}>Alan&apos;s question: What could you leave out?</span>
                  <span style={chip}>Review &amp; refinement ! room to improve</span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, background: '#0b0f14', border: '1px solid #1f2937', borderRadius: 10, padding: 16 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: '#f9fafb' }}>Next time you shoot</h3>
                <p style={{ margin: 0 }}>{c.next_time_habit}</p>
              </div>
              <p style={{ margin: 0, fontSize: 14, color: '#9ca3af' }}>
                Then judge your re-edit against the same intention{intention ? `: does “${shortText(intention, 60)}” come through first?` : '.'}
              </p>
            </div>
          </section>

          <p style={{ margin: '8px 0 0', fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9ca3af', fontWeight: 700 }}>
            What to take away: your photo through Alan&apos;s framework
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
            <div style={{ flex: '1 1 360px', background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#f9fafb' }}>Four questions Alan asks of every photo</h2>
              <p style={{ margin: 0, fontSize: 13, color: '#9ca3af' }}>Ask these yourself next time, before you press the shutter.</p>
              <div className="ar-pc-take" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {takeawayQs.map((q) => (
                  <a key={q.label} href={q.href} style={{ background: '#0b0f14', border: '1px solid #1f2937', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 4, textDecoration: 'none', color: '#e5e7eb' }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: ORANGE }}>{q.label}</span>
                    <span style={{ fontSize: 13 }}>{q.answer}</span>
                    <span style={{ fontSize: 12, color: '#9ca3af' }}>{q.stepHint}</span>
                  </a>
                ))}
              </div>
            </div>
            <div style={{ flex: '1 1 360px', background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#f9fafb' }}>The four judgement areas</h2>
              <p style={{ margin: 0, fontSize: 13, color: '#9ca3af' }}>How your photo did in each area Alan judges.</p>
              <div className="ar-pc-take" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, fontSize: 13 }}>
                {takeawayJa.map((area, i) => {
                  const raw = area.raw || {};
                  const v = judgementVerdict(raw);
                  const defaultStep = [3, 4, 2, 5][i];
                  return (
                    <a
                      key={area.name}
                      href={area.href}
                      style={{
                        background: '#0b0f14',
                        border: v.main ? `1px solid ${ORANGE_DK}` : '1px solid #1f2937',
                        borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 4,
                        textDecoration: 'none', color: '#cbd5e1'
                      }}
                    >
                      <strong style={{ color: v.main ? ORANGE : '#f9fafb', fontSize: 14 }}>{area.name}</strong>
                      <span style={{ color: '#9ca3af' }}>{area.prompt}</span>
                      <span>
                        <span style={{ color: v.color, fontWeight: 700 }}>{v.icon} {v.label}.</span>{' '}
                        {shortText(raw.answer, 80)}
                      </span>
                      <span style={{ color: ORANGE, fontWeight: 600 }}>→ Step {raw.step || defaultStep}</span>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>

          <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 20, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
            <p style={{ margin: 0, fontSize: 15 }}>Was this critique useful?</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {[
                ['yes', 'Yes, spot on'],
                ['partly', 'Partly'],
                ['not_really', 'Not really']
              ].map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => sendFeedback(v)}
                  style={{
                    ...outlineBtnSm,
                    borderColor: feedback === v ? ORANGE_DK : '#374151',
                    color: feedback === v ? ORANGE : '#f9fafb'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <a href={`/tools/photo-critique?parent=${id}`} style={{ background: ORANGE_DK, color: '#0b0f14', border: 0, borderRadius: 10, fontSize: 15, fontWeight: 700, padding: '12px 22px', minHeight: 44, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              Upload my re-edit
            </a>
            <a href="https://www.alanranger.com/book-a-photography-course-near-me" style={outlineBtn}>Book a 1-2-1 on this photo</a>
            <button type="button" onClick={() => window.print()} style={outlineBtn}>Download as PDF</button>
          </div>
        </div>
      </div>
    </>
  );
}
