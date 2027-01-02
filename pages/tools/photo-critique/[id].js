import Head from 'next/head';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import {
  authHeaders,
  bindMemberToolSession,
  dropSessionFromRouter,
  isAdminReviewContext,
  ensureSession,
  clearCritiqueHandoffAttempted,
  getStoredSession,
  decodeSessionPayload,
  reloginForCritique,
  reloginIfStale,
  clearStoredSession,
  isDemoInviteSession
} from '../../../lib/photo-critique/client-session';
import {
  FOUR_QUESTIONS,
  JUDGEMENT_AREAS,
  GLANCE_META,
  AREA_IDS,
  BRAND,
  STAGE_COLOURS,
  resolveStageVerdict,
  step2Points,
  step3Points,
  techniqueLineDisplay,
  normalizeSteps,
  judgementVerdict,
  lessonOf,
  lessonChipLabel,
  questionById,
  areaById,
  frameworkAnswers,
  stripIntentionRepeat,
  cropThumbsFromImages,
  bodyToBullets,
  STATUS,
  STEP_QUESTION_ID,
  step4PanelChrome
} from '../../../lib/photo-critique/result-framework';
import { buildMarkers } from '../../../lib/photo-critique/markers';
import { PhotoWithMarkers, MarkerBadge, MarkerLabelLink } from '../../../components/photo-critique/PhotoZoom';
import MemberFeedbackPanel from '../../../components/photo-critique/MemberFeedbackPanel';
import CritiqueInlineText from '../../../components/photo-critique/CritiqueInlineText';
import siteUrls from '../../../lib/site-urls';
import { BrandRow } from '../../../components/BrandLogo';
import { formatCritiqueWhen } from '../../../lib/photo-critique/critique-time';
import pcStyles from '../../../styles/PhotoCritique.module.css';
import ShareLinkControl, { useAdminViewer } from '../../../components/photo-critique/ShareLinkControl';
import CritiqueLoginEnded from '../../../components/photo-critique/CritiqueLoginEnded';
import CritiquePacksPanel from '../../../components/photo-critique/CritiquePacksPanel';
import DemoPackCounts from '../../../components/photo-critique/DemoPackCounts';
import { handoffDebugStep } from '../../../lib/photo-critique/handoff-debug';

const { BOOK_COURSE_URL, DASHBOARD_URL, ACADEMY_HOME_URL, PATHS } = siteUrls;
const FONT = 'Arial, "Helvetica Neue", Helvetica, sans-serif';
const H = '#f9fafb';
const TXT = '#e5e7eb';
const SUB = '#cbd5e1';
const MUT = '#9ca3af';
const CARD = '#111827';
const LINE = '#1f2937';
const INSET = '#0d131c';

const labelStyle = { margin: 0, fontSize: 12, letterSpacing: '.1em', textTransform: 'uppercase', fontWeight: 700, color: MUT };
const smallStyle = { margin: 0, fontSize: 14, color: MUT };
const h1Style = { margin: 0, fontSize: 30, fontWeight: 700, lineHeight: 1.25, color: H };
const h2SecStyle = { margin: 0, fontSize: 22, fontWeight: 700, lineHeight: 1.25 };
const h3Style = { margin: 0, fontSize: 18, fontWeight: 700, lineHeight: 1.25, color: H };

const outlineBtn = {
  background: 'transparent', border: '1px solid #374151', color: H, borderRadius: 10,
  font: 'inherit', fontSize: 15, padding: '12px 22px', minHeight: 44, cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center'
};
const outlineBtnSm = { ...outlineBtn, fontSize: 14, padding: '8px 16px', minHeight: 44 };

const steplinkStyle = {
  fontSize: 13, color: SUB, border: '1px solid #374151', borderRadius: 999, padding: '2px 10px',
  display: 'inline-block', textDecoration: 'none'
};

function verdictKind(v) {
  if (v?.color === STATUS.main) return 'main';
  if (v?.ok === true || v?.icon === '✓') return 'ok';
  if (v?.icon === '?') return 'na';
  return 'warn';
}

function verdictWordColor(kind) {
  if (kind === 'ok') return STATUS.ok;
  if (kind === 'main') return STATUS.main;
  if (kind === 'na') return STATUS.mute;
  return STATUS.warn;
}

function StatusIc({ kind, size = 20 }) {
  const bg = verdictWordColor(kind);
  const sym = kind === 'ok' ? '✓' : kind === 'na' ? '?' : '!';
  const fg = kind === 'na' ? TXT : '#0b0f14';
  return (
    <span
      aria-hidden
      style={{
        width: size, height: size, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        fontSize: Math.round(size * 0.6), fontWeight: 700, background: bg, color: fg, flex: `0 0 ${size}px`, marginTop: size <= 16 ? 0 : 2
      }}
    >
      {sym}
    </span>
  );
}

function VerdictInline({ v, showLabel }) {
  const kind = verdictKind(v);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700, whiteSpace: 'nowrap' }}>
      {showLabel ? <span style={{ fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', color: H }}>Verdict</span> : null}
      <StatusIc kind={kind} />
      <span style={{ color: verdictWordColor(kind) }}>{v.label}</span>
    </span>
  );
}

function incompleteCritiqueHeadline(status) {
  if (status === 'failed' || status === 'error') return 'Failed';
  if (status === 'queued') return 'Not finished — queued in batch';
  if (status === 'uploading') return 'Not finished — still preparing';
  return 'Not finished';
}

function isDemoInvitee(demo) {
  return Boolean(demo) || isDemoInviteSession();
}

function reeditUploadHref(id) {
  return `${PATHS.CRITIQUE_TOOL}?parent=${encodeURIComponent(id)}`;
}

function ReeditUploadLink({ id, label = 'Upload my re-edit' }) {
  if (!id) return null;
  return (
    <a
      className="ar-pc-reedit"
      href={reeditUploadHref(id)}
      onClick={(e) => { if (reloginIfStale()) e.preventDefault(); }}
    >
      {label}
    </a>
  );
}

function DemoAwareNav({ demo, reeditId }) {
  const invitee = isDemoInvitee(demo);
  const home = invitee ? PATHS.CRITIQUE_DEMO : PATHS.CRITIQUE_TOOL;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      <a href={home} style={{ fontSize: 16, textDecoration: 'none', color: BRAND }}>← New critique</a>
      {reeditId ? <ReeditUploadLink id={reeditId} label="Upload re-edit" /> : null}
      <a className={pcStyles.backBtn} href={invitee ? PATHS.CRITIQUE_DEMO : DASHBOARD_URL}>
        {invitee ? 'Back to my demo' : 'Back to Academy'}
      </a>
    </div>
  );
}

function DemoPageHeading({ demo }) {
  if (!demo) return null;
  return (
    <>
      <BrandRow size="results" spaced>
        <h1 className={pcStyles.title}>
          <span className={pcStyles.titleIcon} aria-hidden="true">👁</span>
          Photo Critique from Alan Ranger
        </h1>
      </BrandRow>
      {demo.converted ? null : (
        <p className={pcStyles.hint} style={{ marginTop: 0, marginBottom: 14 }}>
          Your private demo · {demo.photos_allowed} photos · until {demo.expires_label}
        </p>
      )}
    </>
  );
}

function IncompleteCritiqueView({ row, photo, shareMode, demo }) {
  const headline = incompleteCritiqueHeadline(row.status);
  const detail = row.status === 'queued'
    ? 'Your photo is in the half-price batch queue. Results usually arrive within the hour — refresh this page later.'
    : (row.status === 'failed' || row.status === 'error')
      ? 'This run did not complete. You can try again from the Photo Critique tool.'
      : 'This critique is not ready yet. Refresh in a few minutes or check your critiques list.';
  return (
    <div style={{ width: 'min(1120px, 94vw)', margin: '0 auto', fontSize: 16, lineHeight: 1.6, color: TXT }}>
      {!shareMode ? (
        isDemoInvitee(demo) ? (
          <>
            <DemoPageHeading demo={demo} />
            <DemoAwareNav demo={demo} />
          </>
        ) : <BrandRow />
      ) : null}
      <h1 style={{ ...h1Style, marginTop: 24 }}>{headline}</h1>
      <p style={{ color: SUB, maxWidth: 560 }}>{detail}</p>
      {row.upload_filename ? (
        <p style={{ fontSize: 14, color: MUT }}>File: {row.upload_filename}</p>
      ) : null}
      {(photo?.url || photo?.signedUrl) ? (
        <img
          src={photo.url || photo.signedUrl}
          alt=""
          style={{ marginTop: 20, maxWidth: '100%', maxHeight: 420, borderRadius: 12, border: `1px solid ${LINE}` }}
        />
      ) : null}
    </div>
  );
}

function stepNumStyle(stage) {
  const st = STAGE_COLOURS[stage];
  return {
    fontSize: 12, fontWeight: 700, letterSpacing: '.08em', color: st,
    border: `1px solid color-mix(in srgb, ${st} 55%, transparent)`,
    background: `color-mix(in srgb, ${st} 12%, transparent)`,
    borderRadius: 6, padding: '2px 8px'
  };
}

function StepHeading({ stage, n, title, extra }) {
  return (
    <div id={n ? `step${n}` : undefined} className="ar-pc-step-h" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      {n ? <span style={stepNumStyle(stage)}>STEP {n}</span> : null}
      <h3 style={h3Style}>{title}</h3>
      {extra || null}
    </div>
  );
}

function StepMetaLine({ step, areaIds, areas, stepData }) {
  const qid = stepData?.question_id || STEP_QUESTION_ID[step] || null;
  const q = qid ? questionById(qid) : null;
  const ids = Array.isArray(areaIds) ? areaIds : [];
  const areaParts = ids.map((aid) => {
    const meta = areaById(aid);
    const raw = areas?.ja?.(aid) || {};
    const jv = judgementVerdict(raw);
    const name = meta?.name || aid;
    if (step === 4 && jv.main) return `${name} (main issue)`;
    return name;
  });
  const bits = [];
  if (q) bits.push(`Alan\u2019s question: ${q.label}`);
  if (areaParts.length) bits.push(`${areaParts.length > 1 ? 'Areas' : 'Area'}: ${areaParts.join(', ')}`);
  if (!bits.length) return null;
  return <p style={{ margin: 0, fontSize: 13, color: MUT }}>{bits.join(' · ')}</p>;
}

function pointKind(status) {
  return status === 'warn' ? 'warn' : 'ok';
}

function IcList({ items, labelKey, markerByKey, keyPrefix }) {
  if (!items?.length) return null;
  return (
    <ul className="ar-pc-iclist" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {items.map((pt, i) => {
        const kind = pointKind(pt.status);
        const label = labelKey ? pt[labelKey] : null;
        const text = pt.text || pt;
        const mid = markerByKey && keyPrefix ? markerByKey[`${keyPrefix}:${i}`] : null;
        const linkable = kind === 'warn' && mid && label;
        return (
          <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 16, color: TXT }}>
            {mid ? <MarkerBadge markerId={mid} kind={kind === 'warn' ? 'warn' : 'ok'} /> : <StatusIc kind={kind} />}
            <span>
              {linkable ? (
                <><MarkerLabelLink text={`${label}:`} markerId={mid} /> <CritiqueInlineText text={text} /></>
              ) : label ? (
                <><strong style={{ color: H }}>{label}:</strong> <CritiqueInlineText text={text} /></>
              ) : (
                <CritiqueInlineText text={text} />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function lowerFirstKeepProper(s) {
  const t = String(s || '').trim();
  if (!t) return t;
  if (/^I\b/.test(t)) return t;
  if (/^[A-Z]{2}/.test(t)) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

function upperFirstKeepI(s) {
  const t = String(s || '').trim();
  if (!t) return t;
  if (/^I\b/.test(t)) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function VerdictBar({ v }) {
  const kind = verdictKind(v);
  const word = v.label;
  const because = v.because ? lowerFirstKeepProper(v.because) : v.because;
  return (
    <div className="ar-pc-vbar" style={{ padding: '14px 24px', borderBottom: `1px solid ${LINE}`, display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 16, color: TXT }}>
      <span style={{ fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', fontWeight: 700, color: H, paddingTop: 3, flexShrink: 0 }}>Verdict</span>
      <span style={{ flex: '1 1 auto', minWidth: 0 }}>
        {because ? (
          <>
            <strong style={{ color: verdictWordColor(kind) }}>{word}</strong>
            {`, because ${because}`}
          </>
        ) : (
          <strong style={{ color: verdictWordColor(kind) }}>{word}</strong>
        )}
      </span>
    </div>
  );
}

function StageSectionHead({ stage, sub, v }) {
  const st = STAGE_COLOURS[stage];
  return (
    <div
      className="ar-pc-sec-head"
      style={{
        padding: '16px 24px', borderBottom: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between',
        alignItems: 'center', gap: 10, flexWrap: 'wrap',
        background: `color-mix(in srgb, ${st} 11%, ${CARD})`, borderRadius: '12px 12px 0 0'
      }}
    >
      <h2 style={{ ...h2SecStyle, color: st }}>
        {GLANCE_META[stage].title}{' '}
        <span style={{ fontSize: 16, fontWeight: 400, color: MUT }}>· {sub}</span>
      </h2>
      <VerdictInline v={v} />
    </div>
  );
}

function glanceStepLink(stage, mainStage) {
  if (stage === 'feel' && mainStage === 'feel') {
    return { href: '#step4', label: 'Main issue: Step 4 →', main: true };
  }
  if (stage === 'feel' && mainStage === 'none') {
    return { href: '#step4', label: 'Step 4', main: false };
  }
  const nums = GLANCE_META[stage]?.stepNums || [];
  let label = '';
  if (nums.length >= 2) label = `Steps ${nums[0]}–${nums[nums.length - 1]}`;
  else if (nums.length === 1) label = `Step ${nums[0]}`;
  return { href: GLANCE_META[stage]?.href || '#', label, main: false };
}

function BodyBullets({ text }) {
  const items = bodyToBullets(text);
  if (!items.length) return null;
  if (items.length === 1) {
    return (
      <p style={{ margin: 0, fontSize: 16, color: TXT }}>
        <CritiqueInlineText text={items[0]} />
      </p>
    );
  }
  return (
    <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 16, color: TXT }}>
      {items.map((line, i) => (
        <li key={i}><CritiqueInlineText text={line} /></li>
      ))}
    </ul>
  );
}

function MeasurementsBox({ lines, defaultOpen = false }) {
  const items = (lines || []).map((l) => String(l || '').trim()).filter(Boolean);
  if (!items.length) return null;
  const body = items.length === 1 && !items[0].includes('\n')
    ? <p style={{ margin: '6px 0 0', color: MUT }}><CritiqueInlineText text={items[0]} /></p>
    : (
      <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: MUT }}>
        {items.map((line, i) => (
          <li key={i}><CritiqueInlineText text={line} /></li>
        ))}
      </ul>
    );
  return (
    <details className="ar-pc-meas" open={defaultOpen || undefined} style={{ fontSize: 14, color: MUT, marginTop: 4 }}>
      <summary style={{ cursor: 'pointer', color: SUB }}>The measurements behind this</summary>
      {body}
    </details>
  );
}

function WhyLesson({ why, lessonId }) {
  const lesson = lessonOf(lessonId);
  const label = lessonChipLabel(lesson);
  if (/^see step 4\.?$/i.test(String(why || '').trim())) return null;
  if (!why && !lesson) return null;
  return (
    <p style={{ margin: 0, fontSize: 15, color: SUB }}>
      <strong style={{ color: H }}>Why it matters:</strong>{' '}
      {why ? <CritiqueInlineText text={why} /> : null}
      {lesson?.url ? (
        <>
          {' '}
          <a href={lesson.url} target="_blank" rel="noreferrer" style={{ color: BRAND, textDecoration: 'none' }}>{label}</a>
        </>
      ) : null}
    </p>
  );
}

const TAG_MAIN = {
  fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: '#fecaca',
  background: '#3b1215', borderRadius: 6, padding: '3px 8px', marginLeft: 'auto'
};

function step4TagStyle(chrome) {
  return {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: '.08em',
    textTransform: 'uppercase',
    color: chrome.tagColor,
    background: chrome.tagBg,
    borderRadius: 6,
    padding: '3px 8px',
    marginLeft: 'auto'
  };
}

function AwaitingIntention({ row, images, onDone, demo }) {
  const [choices, setChoices] = useState([]);
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [err, setErr] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const currentRef = useRef(null);
  const thumb = images.thumb || images.working;

  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return undefined;
    }
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, [busy]);

  useEffect(() => {
    const fromCol = Array.isArray(row.suggested_intentions) ? row.suggested_intentions : null;
    const fromJson = Array.isArray(row.critique?.suggested_intentions) ? row.critique.suggested_intentions : null;
    setChoices(fromCol || fromJson || []);
  }, [row]);

  useEffect(() => {
    const el = currentRef.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mobile = window.matchMedia('(max-width: 600px)').matches;
    const offset = 24 + (mobile ? 64 : 0);
    const top = el.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
    const focusable = el.querySelector('button:not([disabled]), textarea');
    if (focusable) focusable.focus({ preventScroll: true });
  }, [choices]);

  async function pick(text, intention_source = 'own_written') {
    if (!text?.trim() || busy) return;
    setSelected(text.trim());
    setBusy(true);
    setErr('');
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/photo-critique/choose-intention', {
        method: 'POST',
        headers,
        body: JSON.stringify({ critique_id: row.id, intention: text.trim(), intention_source })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not finish critique');
      onDone?.();
    } catch (e) {
      setErr(e.message || String(e));
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <DemoPageHeading demo={demo} />
      <DemoAwareNav demo={demo} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
        {thumb ? (
          <img src={thumb} alt="" style={{ width: 'min(320px,90vw)', height: 'auto', maxHeight: '70vh', objectFit: 'contain', borderRadius: 12, display: 'block' }} />
        ) : null}
        <div style={{ flex: '1 1 280px' }}>
          <h1 style={h1Style} data-step-heading="1">Choose an intention</h1>
          <p style={{ margin: '8px 0 0', color: SUB, fontSize: 16 }}>Pick the one closest to what made you stop, or write your own</p>
        </div>
      </div>
      <div ref={currentRef} className={pcStyles.stepWrap} data-step="intention" data-step-mode="current">
        <p className={pcStyles.youAreHere}>▼ YOU ARE HERE</p>
        <section className={`${pcStyles.stepCard} ${pcStyles.stepMode_current}`} aria-current="step">
          <div className={pcStyles.stepCardHead}>
            <h3 className={pcStyles.stepLabel}>Your intention</h3>
            <span className={`${pcStyles.stepPill} ${pcStyles.pill_current}`}>Do this now</span>
          </div>
      {choices.map((c, i) => {
        const isSel = busy && selected === c;
        const dim = busy && selected && selected !== c;
        return (
          <button
            key={`${i}-${c.slice(0, 20)}`}
            type="button"
            disabled={busy}
            onClick={() => pick(c, `suggested_${i + 1}`)}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left',
              border: isSel ? `2px solid ${BRAND}` : '1px solid #1f2937',
              background: isSel ? '#1c1408' : '#111827',
              borderRadius: 10, padding: '14px 18px', color: dim ? '#cbd5e1' : '#f9fafb',
              opacity: dim ? 0.4 : 1, cursor: busy ? 'default' : 'pointer', font: 'inherit', fontSize: 16
            }}
          >
            {isSel ? <span style={{ color: BRAND, fontWeight: 700 }}>✓</span> : null}
            <span><strong style={{ color: isSel ? BRAND : undefined }}>{i + 1}.</strong> {c}</span>
            {isSel ? <span style={{ marginLeft: 'auto', fontSize: 12, color: BRAND, fontWeight: 700 }}>YOUR CHOICE</span> : null}
          </button>
        );
      })}
      <label style={{ fontSize: 14, color: '#9ca3af', opacity: busy ? 0.4 : 1 }}>Or write my own</label>
      <textarea
        value={own}
        onChange={(e) => setOwn(e.target.value)}
        disabled={busy}
        style={{
          width: '100%', minHeight: 80, background: '#0b0f14', color: '#f9fafb', border: '1px solid #1f2937',
          borderRadius: 10, padding: 12, font: 'inherit', opacity: busy ? 0.4 : 1, boxSizing: 'border-box'
        }}
      />
      <button
        type="button"
        disabled={busy || !own.trim()}
        onClick={() => pick(own.trim(), 'own_written')}
        style={{
          ...outlineBtn,
          background: busy || !own.trim() ? 'transparent' : BRAND,
          color: busy || !own.trim() ? MUT : '#0b0f14',
          borderColor: busy || !own.trim() ? '#374151' : BRAND,
          opacity: busy ? 0.45 : 1,
          fontWeight: 700,
          alignSelf: 'flex-start',
          cursor: busy || !own.trim() ? 'default' : 'pointer'
        }}
      >
        Continue with my intention
      </button>
      {err ? <p style={{ color: '#f87171' }}>{err}</p> : null}
      {busy ? (
        <p style={{ color: '#9ca3af', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: BRAND,
              display: 'inline-block',
              opacity: 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed * 2))
            }}
          />
          {elapsed >= 150
            ? 'Taking longer than usual, still working.'
            : elapsed >= 75
              ? 'Writing the critique · almost there'
              : `Writing the critique · Thinking… ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`}
        </p>
      ) : null}
        </section>
      </div>
    </div>
  );
}


const REEDIT_STATUS = {
  fixed: 'fixed',
  largely_fixed: 'largely fixed',
  partly: 'partly',
  not_yet: 'not yet'
};

function PairCell({ src, cap, onOpen, capColor }) {
  if (!src) return <div><div style={{ aspectRatio: '3 / 2', background: '#1f2937', borderRadius: 10 }} /><p className="ar-pc-cap">{cap}</p></div>;
  return (
    <div>
      <button type="button" onClick={() => onOpen({ src, label: cap })} style={{ padding: 0, border: 0, background: 'transparent', cursor: 'pointer', width: '100%', display: 'block' }}>
        <img src={src} alt={cap} style={{ width: '100%', aspectRatio: '3 / 2', objectFit: 'contain', borderRadius: 10, display: 'block', background: '#0b0f14' }} />
      </button>
      <p className="ar-pc-cap" style={{ margin: '6px 0 0', fontSize: 13, fontWeight: 700, letterSpacing: 0, textTransform: 'none', color: capColor || '#9ca3af' }}>{cap}</p>
    </div>
  );
}

function ReeditPair({ before, beforeDate, after, afterDate, onOpen }) {
  return (
    <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: 18 }}>
      <div className="ar-pc-pair" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <PairCell src={before} cap={`ORIGINAL · ${formatCritiqueWhen(beforeDate)}`} capColor={BRAND} onOpen={onOpen} />
        <PairCell src={after} cap={`LATEST RE-EDIT · ${formatCritiqueWhen(afterDate)}`} onOpen={onOpen} />
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 13, color: '#9ca3af' }}>Tap either photo to view it full size. On phones they stack.</p>
    </div>
  );
}

function SinceColumn({ title, color, items }) {
  return (
    <div>
      <h3 style={{ margin: '0 0 8px', fontSize: 15, color }}>{title}</h3>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {(items || []).filter(Boolean).map((t, i) => <li key={i} style={{ marginBottom: 5 }}>{t}</li>)}
      </ul>
    </div>
  );
}

function SinceOriginal({ cmp, original }) {
  const status = REEDIT_STATUS[cmp.parent_issue_status] || cmp.parent_issue_status;
  const quoted = original?.main_issue || cmp.parent_issue_summary;
  const noMain = cmp.parent_issue_status === 'fixed' && /^no main issue$/i.test(String(quoted || ''));
  return (
    <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: 18 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 700, color: H }}>Since your original</h2>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: '#9ca3af' }}>
        {noMain
          ? <>Your original critique had <i>no main issue</i>.</>
          : <>Your original main issue was: <i>{quoted}</i></>}
        {' '}Now: <b style={{ color: '#22c55e' }}>{status}</b>.
      </p>
      <SinceColumn title="✓ What improved" color="#22c55e" items={cmp.improved} />
    </div>
  );
}

function SinceLastVersion({ cmp, lastWhen }) {
  return (
    <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: 18 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 700, color: H }}>
        Since your last version{lastWhen ? ` (${lastWhen})` : ''}
      </h2>
      {cmp.since_last ? <p style={{ margin: '0 0 12px', fontSize: 15, color: TXT }}>{cmp.since_last}</p> : null}
      <div className="ar-pc-tech" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12 }}>
        <SinceColumn title="! Still holding it back" color={STATUS.warn} items={cmp.still_holding} />
        <SinceColumn title="→ One next step" color={BRAND} items={[cmp.next_step]} />
      </div>
    </div>
  );
}

function isSharePath(pathname) {
  return String(pathname || '').includes('/photo-critique/share/');
}

const CROP_ZOOM_STEPS = [100, 200, 400];

function cropZoomNote(nat, origW, origH) {
  if (!nat) return '';
  const size = origW && origH
    ? ` to ${nat} pixels (your original is ${origW} × ${origH})`
    : ` to ${nat} pixels`;
  return `This close-up is reduced${size}, so the zoom is not necessarily a reflection of resolution against the original.`;
}

function CropLightbox({ crop, origW, origH, onClose }) {
  const [zoom, setZoom] = useState(200);
  const [nat, setNat] = useState(0);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const px = nat ? Math.round(nat * (zoom / 100)) : undefined;
  const note = cropZoomNote(nat, origW, origH);

  return (
    <div className="ar-pc-crop-lb" role="dialog" aria-label={crop.label} data-testid="ar-pc-crop-lightbox">
      <div className="ar-pc-crop-lbbar">
        <p>{crop.label} · {zoom}%</p>
        <div className="ar-pc-crop-lbzooms" role="group" aria-label="Zoom">
          {CROP_ZOOM_STEPS.map((z) => (
            <button
              key={z}
              type="button"
              className={z === zoom ? 'on' : undefined}
              aria-pressed={z === zoom}
              data-testid={`ar-pc-crop-zoom-${z}`}
              onClick={() => setZoom(z)}
            >
              {z}%
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} style={outlineBtnSm}>Close</button>
      </div>
      {note ? <p className="ar-pc-crop-lbnote" data-testid="ar-pc-crop-zoom-note">{note}</p> : null}
      <div className="ar-pc-crop-lbview">
        <img
          src={crop.src}
          alt={crop.label}
          onLoad={(e) => setNat(e.currentTarget.naturalWidth)}
          style={px ? { width: px, height: 'auto' } : undefined}
        />
      </div>
    </div>
  );
}

export default function PhotoCritiqueDetailPage() {
  const router = useRouter();
  const shareMode = isSharePath(router.pathname);
  const shareToken = shareMode ? String(router.query.token || '') : '';
  const { id: routeId } = router.query;
  const id = shareMode ? null : routeId;
  const adminViewer = useAdminViewer(!shareMode);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [shareUnavailable, setShareUnavailable] = useState(false);
  const [needLogin, setNeedLogin] = useState(false);
  const [showCrops, setShowCrops] = useState(true);
  const showCropsRef = useRef(true);
  const [lightbox, setLightbox] = useState(null);
  const [demo, setDemo] = useState(null);
  const [allowance, setAllowance] = useState(null);
  showCropsRef.current = showCrops;

  async function loadShare() {
    if (!shareToken) return;
    try {
      const res = await fetch(`/api/photo-critique/share/${encodeURIComponent(shareToken)}`);
      const json = await res.json();
      if (!res.ok) {
        if (json.code === 'revoked_or_unknown' || res.status === 404) {
          setShareUnavailable(true);
          return;
        }
        throw new Error(json.error || 'Failed to load');
      }
      setData(json);
    } catch (e) {
      setError(e.message);
    }
  }

  async function load(passedToken) {
    if (!id) return;
    try {
      const token = passedToken || await ensureSession();
      const headers = await authHeaders();
      if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
      if (!headers.Authorization) {
        handoffDebugStep('load', { reason: 'no-authorization' });
        dropSessionFromRouter(router);
        if (reloginForCritique()) return;
        setNeedLogin(true);
        return;
      }
      const res = await fetch(`/api/photo-critique/${id}`, { headers });
      handoffDebugStep('load', { status: res.status });
      if (res.status === 401) {
        dropSessionFromRouter(router);
        if (reloginForCritique()) return;
        setNeedLogin(true);
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load');
      if (token || headers.Authorization) clearCritiqueHandoffAttempted();
      dropSessionFromRouter(router);
      setData(json);
      try {
        const demoRes = await fetch('/api/photo-critique/demo-me', { headers });
        const demoJson = await demoRes.json().catch(() => ({}));
        setDemo(demoJson.demo ? demoJson : null);
      } catch (_e) {
        setDemo(null);
      }
      try {
        const listRes = await fetch('/api/photo-critique/list?page=1', { headers });
        const listJson = await listRes.json().catch(() => ({}));
        if (listRes.ok) setAllowance(listJson.allowance || null);
      } catch (_e) {
        setAllowance(null);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    if (!router.isReady) return;
    if (shareMode) {
      if (!shareToken) return;
      loadShare();
      return;
    }
    if (!id) return;
    const bound = bindMemberToolSession(router.query);
    if (!bound) {
      dropSessionFromRouter(router);
      if (isAdminReviewContext()) {
        setNeedLogin(true);
        return;
      }
      if (reloginForCritique()) return;
      setNeedLogin(true);
      return;
    }
    dropSessionFromRouter(router);
    load(bound);
  }, [router.isReady, id, shareMode, shareToken]);

  useEffect(() => {
    if (shareMode) return undefined;
    function onVis() {
      if (document.visibilityState !== 'visible') return;
      reloginIfStale();
    }
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [shareMode]);

  useEffect(() => {
    if (shareMode || needLogin || error || !id || !router.isReady) return undefined;
    const status = data?.critique?.status;
    if (status === 'complete' || status === 'failed' || status === 'error') return undefined;
    const bound = bindMemberToolSession(router.query);
    if (!bound) return undefined;
    const t = setInterval(() => load(bound), 2000);
    return () => clearInterval(t);
  }, [shareMode, needLogin, error, id, router.isReady, data?.critique?.status]);

  // PDF/print: force crops + measurement <details> open, then restore.
  useEffect(() => {
    let prevCrops = true;
    const openAll = () => {
      prevCrops = showCropsRef.current;
      setShowCrops(true);
      document.querySelectorAll('details.ar-pc-meas, details.ar-pc-crops').forEach((el) => {
        el.setAttribute('open', '');
      });
    };
    const restore = () => {
      setShowCrops(prevCrops);
    };
    window.addEventListener('beforeprint', openAll);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', openAll);
      window.removeEventListener('afterprint', restore);
    };
  }, []);

  const [reviewMarks, setReviewMarks] = useState([]);
  const reviewMode = useMemo(() => {
    if (shareMode) return false;
    if (typeof window === 'undefined' || !router.isReady) return false;
    if (String(router.query.review || '') !== '1') return false;
    const tok = getStoredSession('critique')
      || (String(router.query.review || '') === '1' ? getStoredSession('admin') : null);
    return !!decodeSessionPayload(tok)?.admin;
  }, [router.isReady, router.query.review, shareMode]);

  const displayId = shareMode ? (data?.critique?.id || '') : id;

  useEffect(() => {
    if (!reviewMode) return undefined;
    function onMsg(ev) {
      if (ev?.data?.type === 'ar-critique-finding-marks' && Array.isArray(ev.data.marks)) {
        setReviewMarks(ev.data.marks);
      }
    }
    window.addEventListener('message', onMsg);
    try { window.parent?.postMessage({ type: 'ar-critique-review-ready' }, '*'); } catch (_e) { /* ignore */ }
    return () => window.removeEventListener('message', onMsg);
  }, [reviewMode]);

  function postFindingMark(payload) {
    try {
      window.parent?.postMessage({
        type: 'ar-critique-finding-mark',
        critiqueId: displayId,
        ...payload
      }, '*');
    } catch (_e) { /* ignore */ }
    setReviewMarks((prev) => {
      const rest = prev.filter((m) => !(m.kind === payload.kind && m.index === payload.index));
      return [...rest, {
        kind: payload.kind,
        index: payload.index,
        text: payload.text || '',
        mark: payload.mark,
        note: payload.note || '',
        correction: payload.note || ''
      }];
    });
  }

  const rowEarly = data?.critique || {};
  const critiqueBody = rowEarly.critique || {};
  const { byKey: markerByKey } = useMemo(() => buildMarkers(critiqueBody), [critiqueBody]);

  if (shareUnavailable) {
    return (
      <>
        <Head>
          <title>Shared critique unavailable | Alan Ranger Academy</title>
          <meta name="robots" content="noindex,nofollow" />
        </Head>
        <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', padding: 40, fontFamily: FONT, maxWidth: 480, margin: '0 auto' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Shared critique unavailable</h1>
          <p style={{ color: '#9ca3af', fontSize: 16, lineHeight: 1.6 }}>
            This shared critique is no longer available.
          </p>
        </div>
      </>
    );
  }

  if (!shareMode && needLogin) {
    const demoHome = isDemoInvitee(demo) || String(router.query.demo || '') === '1'
      ? PATHS.CRITIQUE_DEMO
      : null;
    return (
      <CritiqueLoginEnded stuck={String(router.query.handoff || '') === '1'} demoHome={demoHome} />
    );
  }
  if (error) {
    return (
      <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', padding: 40 }}>
        <p style={{ color: '#f87171' }}>{error}</p>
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
  const tryAnotherPhoto = !!(demo && demo.photos_left > 0 && row.parent_critique_id);
  const showReeditCta = !shareMode && !tryAnotherPhoto;
  const reeditNavId = showReeditCta ? displayId : '';
  const images = data.images || {};
  const photo = images.display || images.working || images.thumb;
  const zoomPhoto = images.working || images.display || images.thumb;
  const natW = Number(row.source_width) || 0;

  if (row.status === 'awaiting_intention') {
    return (
      <>
        <Head><title>{demo ? 'Photo Critique from Alan Ranger' : 'Choose intention | Alan Ranger Academy'}</title></Head>
        <div style={{ minHeight: '100vh', background: '#0b0f14', color: H, fontFamily: FONT, padding: '40px 24px', boxSizing: 'border-box' }}>
          <div style={{ width: 'min(1120px, 94vw)', margin: '0 auto', fontSize: 16, lineHeight: 1.6, color: TXT }}>
            <AwaitingIntention
              row={row}
              images={images}
              demo={demo}
              onDone={() => router.replace(`/tools/photo-critique/${id}`).then(() => load())}
            />
          </div>
        </div>
      </>
    );
  }

  if (row.status !== 'complete') {
    return (
      <>
        <Head><title>{demo ? 'Photo Critique from Alan Ranger' : `${incompleteCritiqueHeadline(row.status)} | Alan Ranger Academy`}</title></Head>
        <div style={{ minHeight: '100vh', background: '#0b0f14', color: H, fontFamily: FONT, padding: '40px 24px', boxSizing: 'border-box' }}>
          <IncompleteCritiqueView row={row} photo={photo} shareMode={shareMode} demo={demo} />
        </div>
      </>
    );
  }

  const dateLabel = row.created_at
    ? new Date(row.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  const fw = frameworkAnswers(c);
  const areasById = Object.fromEntries(AREA_IDS.map((aid) => [aid, fw.ja(aid)]));
  const intention = row.intention || '';
  const step1Body = stripIntentionRepeat(c.step1?.body, intention);
  const crops = cropThumbsFromImages(images);
  const mainStage = c.main_issue_stage || 'feel';
  const seeV = resolveStageVerdict(c, 'see', areasById);
  const feelV = resolveStageVerdict(c, 'feel', areasById);
  const techV = resolveStageVerdict(c, 'technique', areasById);
  const step4Bullets = bodyToBullets(c.step4?.body);
  const s4 = step4PanelChrome(c);
  const step2Pts = step2Points(c.step2);
  const step3Pts = step3Points(c.step3).map((p) => ({ ...p, status: 'ok' }));
  const stageSection = (stage) => ({
    background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, overflow: 'hidden',
    borderTop: `3px solid ${STAGE_COLOURS[stage]}`
  });

  function fqStepHref(steps) {
    if (!steps?.length) return '#';
    return `#step${steps[0]}`;
  }

  function fqStepLabel(steps) {
    if (steps.length >= 2) return `Steps ${steps[0]}–${steps[steps.length - 1]} →`;
    if (steps.length === 1) return `Step ${steps[0]} →`;
    return '';
  }

  return (
    <>
      <Head>
        <title>{demo ? 'Photo Critique from Alan Ranger' : `${c.title || 'Critique'} | Alan Ranger Academy`}</title>
        {shareMode ? <meta name="robots" content="noindex,nofollow" /> : null}
        <style>{`
          html,body{margin:0;background:#0b0f14;font-family:Arial,"Helvetica Neue",Helvetica,sans-serif;color-scheme:dark}
          next-route-announcer,#__next-route-announcer__,#next-route-announcer{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
          a{color:${BRAND};text-decoration:none}a:hover{text-decoration:underline}
          a.ar-pc-reedit,a.ar-pc-reedit:hover,a.ar-pc-reedit:visited{
            background:#E57200!important;color:#111!important;text-decoration:none!important;
            border:2px solid #E57200;border-radius:10px;font-size:15px;font-weight:700;
            padding:12px 22px;min-height:44px;display:inline-flex;align-items:center;
            flex-shrink:0;white-space:nowrap;cursor:pointer;
            -webkit-print-color-adjust:exact;print-color-adjust:exact;forced-color-adjust:none
          }
          a.ar-pc-reedit:hover{filter:brightness(1.08)}
          a.ar-pc-steplink:hover{border-color:#6b7280;text-decoration:none}
          button{font:inherit}
          .ar-pc-root,.ar-pc-root *{font-family:Arial,"Helvetica Neue",Helvetica,sans-serif}
          .ar-pc-root b,.ar-pc-root strong,h1,h2,h3,h4{font-weight:700!important}
          @media (max-width:820px){
            .ar-pc-hero{grid-template-columns:1fr !important}
            .ar-pc-glance{grid-template-columns:1fr !important}
            .ar-pc-glance-col{border-right:0 !important;border-bottom:1px solid ${LINE}}
            .ar-pc-two{grid-template-columns:1fr !important}
            .ar-pc-checks{grid-template-columns:1fr !important}
            .ar-pc-ja{grid-template-columns:1fr !important}
          }
          @media (max-width:640px){.ar-pc-checks{grid-template-columns:1fr !important}}
          @media (max-width:520px){
            .ar-pc-qlist li{grid-template-columns:28px 1fr !important}
            .ar-pc-qs{grid-column:2 !important}
          }
          @media (max-width:700px){.ar-pc-pair{grid-template-columns:1fr !important}}
          @media print{
            html,body,.ar-pc-root{font-family:Arial,"Helvetica Neue",Helvetica,sans-serif!important;font-weight:400}
            .ar-pc-root b,.ar-pc-root strong,h1,h2,h3,h4{font-weight:700!important}
            .ar-pc-crops > *:not(summary),.ar-pc-meas > *:not(summary){display:block !important}
            .ar-pc-crops summary,.ar-pc-meas summary{display:list-item}
            .ar-pc-note-editor{display:none !important}
            .ar-pc-points{order:2}
            .ar-pc-actions{order:3}
            .ar-pc-share-foot{order:4}
            .ar-pc-crop-lb{display:none!important}
          }
          .ar-pc-crop-lb{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.92);display:flex;flex-direction:column;min-height:0}
          .ar-pc-crop-lbbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;width:100%;box-sizing:border-box}
          .ar-pc-crop-lbbar p{margin:0;margin-right:auto;color:#cbd5e1;font-size:14px}
          .ar-pc-crop-lbzooms{display:flex;flex-wrap:wrap;gap:8px}
          .ar-pc-crop-lbzooms button{background:transparent;border:1px solid #374151;color:#f9fafb;border-radius:10px;font:inherit;font-size:14px;padding:8px 16px;min-height:44px;cursor:pointer}
          .ar-pc-crop-lbzooms button.on{border-color:#f9fafb;font-weight:700}
          .ar-pc-crop-lbnote{margin:0 16px 8px;color:#9ca3af;font-size:13px;line-height:1.45;max-width:40em}
          .ar-pc-crop-lbview{flex:1;min-height:0;overflow:auto;padding:16px;box-sizing:border-box}
          .ar-pc-crop-lbview img{display:block;margin:0 auto;border-radius:8px;max-width:none;image-rendering:pixelated}
        `}</style>
      </Head>
      <div className="ar-pc-root" style={{ minHeight: '100vh', background: '#0b0f14', color: H, fontFamily: FONT, fontWeight: 400, padding: '28px 16px 60px', boxSizing: 'border-box' }}>
        <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 28, fontSize: 16, lineHeight: 1.6, color: TXT }}>
          {shareMode ? null : (
            demo ? (
              <>
                <DemoPageHeading demo={demo} />
                <DemoAwareNav demo={demo} reeditId={reeditNavId} />
              </>
            ) : (
              <BrandRow size="results">
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                  <DemoAwareNav demo={demo} reeditId={reeditNavId} />
                </div>
              </BrandRow>
            )
          )}

          {(data.original || data.parent) && c.comparison ? (
            <>
              <ReeditPair
                before={(data.original || data.parent).image}
                beforeDate={(data.original || data.parent).created_at}
                after={photo}
                afterDate={row.created_at}
                onOpen={setLightbox}
              />
              <SinceOriginal cmp={c.comparison} original={data.original || data.parent} />
              <SinceLastVersion cmp={c.comparison} lastWhen={formatCritiqueWhen((data.parent || data.original).created_at)} />
            </>
          ) : null}

          <div className="ar-pc-hero" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 440px) 1fr', gap: 28, alignItems: 'start' }}>
            <div className="ar-pc-hero-img" style={{ maxHeight: '70vh', overflow: 'visible' }}>
              <PhotoWithMarkers
                src={photo}
                zoomSrc={zoomPhoto}
                critique={c}
                natW={natW}
                origW={natW}
                origH={Number(row.source_height) || 0}
                title="Your photo"
                reviewMode={reviewMode}
                findingMarks={reviewMarks}
                onFindingMark={reviewMode ? postFindingMark : null}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, maxWidth: '100%' }}>
              <p style={{ ...labelStyle, marginTop: 0 }}>Your critique · {dateLabel}</p>
              <h1 style={{ ...h1Style, marginTop: 6 }}>{c.title || 'Your critique'}</h1>
              {!shareMode && row.upload_filename ? (
                <p
                  title={row.upload_filename}
                  style={{
                    margin: '6px 0 0',
                    fontFamily: 'Arial, Helvetica, sans-serif',
                    fontSize: 13,
                    fontWeight: 400,
                    color: '#9ca3af',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '100%',
                    minWidth: 0
                  }}
                >
                  File: {row.upload_filename}
                </p>
              ) : null}
              {intention ? (
                <div style={{
                  margin: '16px 0', border: `1.5px solid ${BRAND}`, borderRadius: 12, padding: '16px 18px',
                  display: 'flex', flexDirection: 'column', gap: 8
                }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <p style={labelStyle}>Judged against your intention</p>
                    {(() => {
                      const src = row.intention_source;
                      if (!src) return null;
                      let tag = 'Your own words';
                      const m = String(src).match(/^suggested_([123])$/);
                      if (m) tag = `Suggested by the critique · you chose option ${m[1]}`;
                      else if (src === 'own_upload' || src === 'own_written') tag = 'Your own words';
                      else return null;
                      return (
                        <span style={{ fontSize: 12, border: '1px solid #374151', borderRadius: 999, padding: '2px 10px', color: SUB }}>
                          {tag}
                        </span>
                      );
                    })()}
                  </div>
                  <p style={{ margin: '8px 0 6px', fontSize: 22, fontWeight: 700, lineHeight: 1.35, color: H }}>
                    &ldquo;{intention}&rdquo;
                  </p>
                  <p style={smallStyle}>Everything below is judged against this.</p>
                </div>
              ) : null}
              <p style={{ margin: 0, color: SUB, fontSize: 16 }}>
                Alan judges every photograph in three stages, in this order: what you{' '}
                <strong style={{ color: H }}>saw</strong>, whether that{' '}
                <strong style={{ color: H }}>feeling</strong> reaches the viewer, and whether the{' '}
                <strong style={{ color: H }}>technique</strong> helps or gets in the way.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={labelStyle}>At a glance</p>
            <div className="ar-pc-glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, overflow: 'hidden' }}>
              {[
                ['see', seeV],
                ['feel', feelV],
                ['technique', techV]
              ].map(([k, v], i) => {
                const meta = GLANCE_META[k];
                const link = glanceStepLink(k, mainStage);
                return (
                  <div
                    key={k}
                    className="ar-pc-glance-col"
                    style={{
                      padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 6,
                      borderRight: i < 2 ? '1px solid #4b5563' : undefined,
                      borderTop: `3px solid ${STAGE_COLOURS[k]}`
                    }}
                  >
                    <h2 style={{ ...h2SecStyle, color: STAGE_COLOURS[k], letterSpacing: '.04em' }}>{meta.title}</h2>
                    <p style={smallStyle}>{meta.sub}</p>
                    {v.because ? (
                      <p style={{ margin: 0, fontSize: 15, color: SUB }}>
                        <strong style={{ color: H }}>Because:</strong>{' '}
                        <CritiqueInlineText text={upperFirstKeepI(v.because)} />
                      </p>
                    ) : (c.at_a_glance?.[k]?.sentence ? (
                      <p style={{ margin: 0, fontSize: 16, color: TXT }}>
                        <CritiqueInlineText text={c.at_a_glance[k].sentence} />
                      </p>
                    ) : null)}
                    <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid #374151', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <VerdictInline v={v} showLabel />
                      {link.label ? (
                        link.main ? (
                          <a href={link.href} style={{ fontWeight: 700, fontSize: 15, color: BRAND, textDecoration: 'none' }}>{link.label}</a>
                        ) : (
                          <a href={link.href} className="ar-pc-steplink" style={steplinkStyle}>{link.label}</a>
                        )
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {row.status === 'complete' ? (
            <div className="ar-pc-points">
              <MemberFeedbackPanel
                id={displayId}
                critique={c}
                photo={photo}
                zoomSrc={zoomPhoto}
                natW={natW}
                origH={Number(row.source_height) || 0}
                readOnlyShare={shareMode}
              />
            </div>
          ) : null}

          <p style={{ ...labelStyle, marginBottom: -14 }}>Your review, step by step</p>

          <section id="see" style={stageSection('see')}>
            <StageSectionHead stage="see" sub={GLANCE_META.see.stageSub} v={seeV} />
            <VerdictBar v={seeV} />
            <div style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 26 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <StepHeading stage="see" n={1} title="What you were after" />
                <BodyBullets text={step1Body} />
                <WhyLesson why={c.step1?.why_it_matters} lessonId={c.step1?.lesson_id} />
                <StepMetaLine step={1} areaIds={c.step1?.area_ids} areas={fw} stepData={c.step1} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <StepHeading stage="see" n={2} title="Where the eye goes" />
                {step2Pts.length ? <IcList items={step2Pts} labelKey="label" markerByKey={markerByKey} keyPrefix="step2" /> : <BodyBullets text={c.step2?.body} />}
                <MeasurementsBox lines={[c.step2?.detail]} />
                <WhyLesson why={c.step2?.why_it_matters} lessonId={c.step2?.lesson_id} />
                <StepMetaLine step={2} areaIds={c.step2?.area_ids} areas={fw} stepData={c.step2} />
              </div>
            </div>
          </section>

          <section id="feel" style={stageSection('feel')}>
            <StageSectionHead stage="feel" sub={GLANCE_META.feel.stageSub} v={feelV} />
            <VerdictBar v={feelV} />
            <div style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 26 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <StepHeading stage="feel" n={3} title="What's working" />
                {step3Pts.length ? <IcList items={step3Pts} /> : <BodyBullets text={c.step3?.body} />}
                <WhyLesson why={c.step3?.why_it_matters} lessonId={c.step3?.lesson_id} />
                <StepMetaLine step={3} areaIds={c.step3?.area_ids} areas={fw} stepData={c.step3} />
              </div>
              <div
                data-step4-panel={s4.noMainIssue ? 'refinements' : 'main-issue'}
                style={{ display: 'flex', flexDirection: 'column', gap: 10, border: `1.5px solid ${s4.border}`, borderRadius: 10, padding: 18, background: s4.background }}
              >
                <StepHeading
                  stage="feel"
                  n={4}
                  title={s4.title}
                  extra={<span style={s4.noMainIssue ? step4TagStyle(s4) : TAG_MAIN}>{s4.tag}</span>}
                />
                {c.step4?.headline ? (
                  <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: s4.noMainIssue ? STATUS.ok : H, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    {markerByKey['step4:0'] ? <MarkerBadge markerId={markerByKey['step4:0']} kind="main" /> : null}
                    {markerByKey['step4:0'] ? (
                      <MarkerLabelLink text={c.step4.headline} markerId={markerByKey['step4:0']} />
                    ) : <CritiqueInlineText text={c.step4.headline} />}
                  </p>
                ) : null}
                {step4Bullets.length ? (
                  <ul style={{ margin: 0, paddingLeft: s4.noMainIssue ? 0 : 20, listStyle: s4.noMainIssue ? 'none' : undefined, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 16, color: TXT }}>
                    {step4Bullets.map((line, i) => (
                      <li key={i} style={s4.noMainIssue ? { display: 'flex', gap: 10, alignItems: 'flex-start' } : undefined}>
                        {s4.noMainIssue ? <span style={{ color: STATUS.ok, fontWeight: 700 }} aria-hidden="true">✓</span> : null}
                        <span><CritiqueInlineText text={line} /></span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <MeasurementsBox lines={[c.step4?.detail]} />
                <WhyLesson why={c.step4?.why_it_matters} lessonId={c.step4?.lesson_id} />
                <StepMetaLine step={4} areaIds={c.step4?.area_ids} areas={fw} stepData={c.step4} />
              </div>
            </div>
          </section>

          <section id="technique" style={stageSection('technique')}>
            <StageSectionHead stage="technique" sub={GLANCE_META.technique.stageSub} v={techV} />
            <VerdictBar v={techV} />
            <div style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 26 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h3 style={h3Style}>Technique check</h3>
                <ul className="ar-pc-checks" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 24px', fontSize: 15, color: TXT }}>
                  {(c.technique_lines || []).map((line, i) => {
                    const td = techniqueLineDisplay(line);
                    const kind = td.status === 'unknown' ? 'na' : td.status === 'warn' ? 'warn' : 'ok';
                    const mid = markerByKey[`technique:${i}`];
                    return (
                      <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        {mid ? <MarkerBadge markerId={mid} kind="warn" /> : <StatusIc kind={kind} />}
                        <span>
                          {mid ? <MarkerLabelLink text={`${line.text}`} markerId={mid} /> : <CritiqueInlineText text={line.text} />}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p style={{ margin: 0, fontSize: 13, color: MUT, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  <StatusIc kind="ok" size={14} /> fine · <StatusIc kind="warn" size={14} /> worth fixing ·{' '}
                  <StatusIc kind="na" size={14} /> couldn&apos;t judge from this file (not counted in the verdict)
                </p>
                <MeasurementsBox
                  lines={(c.technique_lines || []).map((line) => {
                    const td = techniqueLineDisplay(line);
                    return line?.detail ? `${td.icon} ${line.detail}` : '';
                  })}
                />
                {crops.length ? (
                  <details
                    className="ar-pc-crops"
                    style={{ fontSize: 14, color: MUT }}
                    open={showCrops}
                    onToggle={(e) => setShowCrops(e.target.open)}
                  >
                    <summary style={{ cursor: 'pointer', color: SUB }}>See the 100% detail crops we checked</summary>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12, marginTop: 10 }}>
                      {crops.map((cr) => (
                        <button
                          key={cr.i}
                          type="button"
                          data-testid={`ar-pc-crop-${cr.i}`}
                          onClick={() => setLightbox(cr)}
                          style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer', color: MUT, textAlign: 'center', width: '100%' }}
                        >
                          <img src={cr.src} alt={cr.label} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                          <span style={{ fontSize: 12, display: 'block', marginTop: 4 }}>{cr.label}</span>
                        </button>
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <StepHeading stage="technique" n={5} title="Improve this photograph: edits, in order" />
                <ol className="ar-pc-edits" style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, color: TXT }}>
                  {(c.edits || []).map((e, i) => {
                    const m = String(e).match(/^([^.:]+[.:])\s*(.*)$/s);
                    return (
                      <li key={i}>
                        {m ? (
                          <><strong style={{ color: H }}>{m[1]}</strong> <CritiqueInlineText text={m[2]} /></>
                        ) : (
                          <CritiqueInlineText text={e} />
                        )}
                      </li>
                    );
                  })}
                </ol>
                <StepMetaLine step={5} areaIds={['review_refinement']} areas={fw} stepData={c.step5} />
                {showReeditCta ? (
                  <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                    <ReeditUploadLink id={displayId} />
                    <span style={{ color: MUT, fontSize: 14 }}>Apply those edits, then upload the new file so this critique can compare before and after.</span>
                  </div>
                ) : null}
              </div>

              <div style={{ background: INSET, border: `1px solid ${LINE}`, borderRadius: 10, padding: 16 }}>
                <h3 style={{ ...h3Style, marginBottom: 6 }}>Next time you shoot</h3>
                <p style={{ margin: 0, fontSize: 16, color: TXT }}>
                  <CritiqueInlineText text={c.next_time_habit} />
                </p>
              </div>
            </div>
          </section>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={labelStyle}>What to take away: your photo through Alan&apos;s framework</p>
            <div className="ar-pc-two" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
              <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 style={h3Style}>Four questions Alan asks of every photo</h3>
                <p style={smallStyle}>Ask these yourself next time, before you press the shutter.</p>
                <ol className="ar-pc-qlist" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column' }}>
                  {FOUR_QUESTIONS.map((q, i) => {
                    const raw = fw.fq(q.id, i);
                    const steps = normalizeSteps(raw, q.defaultSteps);
                    return (
                      <li
                        key={q.id}
                        style={{ display: 'grid', gridTemplateColumns: '28px 1fr auto', gap: '4px 14px', alignItems: 'start', padding: '14px 0', borderTop: i ? `1px solid ${LINE}` : undefined, paddingTop: i ? 14 : 6 }}
                      >
                        <span style={{ width: 26, height: 26, borderRadius: '50%', border: `1px solid ${LINE}`, color: SUB, fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                          {i + 1}
                        </span>
                        <div>
                          <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: H }}>{q.label}</p>
                          <p style={{ margin: '3px 0 0', fontSize: 15, color: SUB }}>
                            <CritiqueInlineText text={raw.answer || ''} />
                          </p>
                        </div>
                        <span className="ar-pc-qs" style={{ fontSize: 13, whiteSpace: 'nowrap', paddingTop: 3 }}>
                          <a href={fqStepHref(steps)} style={{ color: MUT, textDecoration: 'none' }}>{fqStepLabel(steps)}</a>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 style={h3Style}>The four judgement areas</h3>
                <p style={smallStyle}>How your photo did in each area Alan judges.</p>
                <div className="ar-pc-ja" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
                  {JUDGEMENT_AREAS.map((area, i) => {
                    const raw = fw.ja(area.id, i);
                    const v = judgementVerdict(raw);
                    const kind = v.main ? 'main' : verdictKind(v);
                    const steps = normalizeSteps(raw, area.defaultSteps);
                    return (
                      <div
                        key={area.id}
                        style={{
                          background: INSET, border: `1px solid ${v.main ? STATUS.main : LINE}`, borderRadius: 10,
                          padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, color: TXT
                        }}
                      >
                        <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: H }}>{area.name}</h4>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                          <StatusIc kind={kind} />
                          <span style={{ color: H }}>{v.label}</span>
                        </span>
                        <p style={{ margin: 0, color: TXT }}>
                          <CritiqueInlineText text={raw.answer || ''} />
                          {' '}
                          {steps[0] ? (
                            <a href={`#step${steps[0]}`} style={{ color: BRAND, textDecoration: 'none' }}>Step {steps[0]}</a>
                          ) : null}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="ar-pc-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            {shareMode ? (
              <button type="button" onClick={() => window.print()} style={outlineBtn}>Download as PDF</button>
            ) : (
              <>
                {tryAnotherPhoto ? (
                  <a href={PATHS.CRITIQUE_TOOL} className={pcStyles.btnGhost} style={outlineBtn}>Try another photo</a>
                ) : (
                  <ReeditUploadLink id={displayId} />
                )}
                <a href={BOOK_COURSE_URL} style={outlineBtn}>Book a 1-2-1 on this photo</a>
                {adminViewer ? <ShareLinkControl critiqueId={displayId} buttonStyle={outlineBtn} /> : null}
                <button type="button" onClick={() => window.print()} style={outlineBtn}>Download as PDF</button>
              </>
            )}
          </div>
          {demo && !demo.converted && !data?.critique?.parent_critique_id ? (
            <p className={pcStyles.hint}>1 re-edit left for this photo.</p>
          ) : null}
          {demo && !demo.converted && data?.critique?.parent_critique_id ? (
            <div className={pcStyles.counts} style={{ marginTop: 12 }}>
              <span className={pcStyles.countItem}><strong>{demo.photos_left} of {demo.photos_allowed}</strong>photos left</span>
              <span className={pcStyles.countItem}><strong>0</strong>re-edits left on this photo</span>
            </div>
          ) : null}
          {demo ? (
            <div style={{ marginTop: 12 }}>
              <DemoPackCounts demo={demo} allowance={allowance} canOfferPacks={false} styles={pcStyles} />
            </div>
          ) : null}
          {!shareMode && isDemoInvitee(demo) && allowance && !allowance.unlimited
            && (allowance.can_buy_packs || allowance.purchased_paused) ? (
              <div style={{ marginTop: 28, maxWidth: 720 }}>
                {(allowance.left ?? 0) <= 0 ? (
                  <CritiquePacksPanel allowance={allowance} mode="out" isDemo={!!demo} />
                ) : (
                  <a
                    href={(() => {
                      const sess = getStoredSession('critique');
                      const q = new URLSearchParams({ demo: '1', buy: '1' });
                      if (sess) q.set('session', sess);
                      return `${PATHS.CRITIQUE_TOOL}?${q}`;
                    })()}
                    style={{ color: BRAND, fontWeight: 700, fontSize: 15 }}
                  >
                    Buy a critique pack
                  </a>
                )}
              </div>
            ) : null}
          {shareMode ? (
            <p className="ar-pc-share-foot" style={{ margin: 0, fontSize: 13, color: MUT, lineHeight: 1.5 }}>
              Critique by Alan Ranger&apos;s AI Photo Critique (beta) — part of the{' '}
              <a href={ACADEMY_HOME_URL} style={{ color: BRAND, textDecoration: 'none' }}>Alan Ranger Photography Academy</a>
            </p>
          ) : null}
        </div>
      </div>
      {lightbox ? (
        <CropLightbox
          crop={lightbox}
          origW={natW}
          origH={Number(row.source_height) || 0}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </>
  );
}
