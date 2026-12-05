import Head from 'next/head';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import {
  authHeaders,
  ensureSession,
  beginCritiqueHandoff,
  hasCritiqueHandoffAttempted,
  markCritiqueHandoffAttempted,
  clearCritiqueHandoffAttempted,
  critiqueHandoffHref
} from '../../../lib/photo-critique/client-session';
import {
  FOUR_QUESTIONS,
  JUDGEMENT_AREAS,
  GLANCE_META,
  AREA_IDS,
  stageVerdictFromAreas,
  stepHeadingMeta,
  stepColour,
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
  STEP_QUESTION_ID
} from '../../../lib/photo-critique/result-framework';

const ORANGE = '#ff8c42';
const ORANGE_DK = '#E57200';
const chip = { border: '1px solid #374151', borderRadius: 999, padding: '2px 10px', color: '#cbd5e1' };
const chipMain = { border: `1px solid ${STATUS.main}`, borderRadius: 999, padding: '2px 10px', color: STATUS.main };
const outlineBtn = {
  background: 'transparent', border: '1px solid #374151', color: '#f9fafb', borderRadius: 10,
  font: 'inherit', fontSize: 'clamp(14px,1.05vw,17px)', padding: '12px 22px', minHeight: 44, cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center'
};
const outlineBtnSm = { ...outlineBtn, borderRadius: 8, fontSize: 'clamp(13px,1vw,16px)', padding: '10px 18px' };

function StepChip({ n, areasById }) {
  const color = stepColour(n, areasById);
  return (
    <a
      href={`#step${n}`}
      className="ar-pc-step-chip"
      data-step={n}
      style={{
        border: `1px solid ${color}`,
        borderRadius: 999,
        padding: '0 8px',
        textDecoration: 'none',
        color,
        background: `${color}1F`,
        fontWeight: 700,
        fontSize: 'clamp(12px,.9vw,14px)'
      }}
    >
      Step {n}
    </a>
  );
}

function StepHeading({ n, title, areasById }) {
  const m = stepHeadingMeta(n, areasById);
  return (
    <div
      id={`step${n}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
        borderLeft: `4px solid ${m.bar}`,
        paddingLeft: 12
      }}
    >
      <h3 style={{ margin: 0, fontSize: 'clamp(19px,1.5vw,24px)', fontWeight: 800, color: '#f9fafb' }}>{title}</h3>
      <span
        data-step-badge={n}
        style={{
          background: m.badgeBg,
          color: m.badgeFg,
          fontWeight: 800,
          fontSize: 'clamp(11px,.85vw,13px)',
          letterSpacing: '.08em',
          borderRadius: 6,
          padding: '3px 9px'
        }}
      >
        STEP {n}
      </span>
      <span style={{ marginLeft: 'auto', fontSize: 'clamp(16px,1.2vw,19px)', fontWeight: 700, color: m.labelColor }}>{m.label}</span>
    </div>
  );
}

function BodyBullets({ text }) {
  const items = bodyToBullets(text);
  if (!items.length) return null;
  if (items.length === 1) return <p style={{ margin: 0 }}>{items[0]}</p>;
  return (
    <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {items.map((line, i) => <li key={i}>{line}</li>)}
    </ul>
  );
}

function MeasurementsBox({ lines, defaultOpen = false }) {
  const items = (lines || []).map((l) => String(l || '').trim()).filter(Boolean);
  if (!items.length) return null;
  return (
    <details
      className="ar-pc-meas"
      open={defaultOpen || undefined}
      style={{ fontSize: 'clamp(13px,1vw,16px)', color: '#9ca3af', marginTop: 4 }}
    >
      <summary style={{ cursor: 'pointer', color: '#cbd5e1', listStyle: 'none' }}>
        ▸ Show the measurements
      </summary>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: '#9ca3af' }}>
        {items.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
    </details>
  );
}

function WhyLesson({ why, lessonId }) {
  const lesson = lessonOf(lessonId);
  const label = lessonChipLabel(lesson);
  // Prompt may set "See Step 4." when why would only restate the diagnosis — drop the line (mock).
  if (/^see step 4\.?$/i.test(String(why || '').trim())) return null;
  if (!why && !lesson) return null;
  return (
    <p style={{ margin: 0, fontSize: 'clamp(14px,1.05vw,17px)', color: '#cbd5e1' }}>
      <strong style={{ color: '#f9fafb' }}>Why it matters:</strong> {why || ''}
      {lesson?.url ? (
        <>
          {' '}
          <a href={lesson.url} target="_blank" rel="noreferrer" style={{ color: ORANGE, textDecoration: 'none' }}>{label}</a>
        </>
      ) : null}
    </p>
  );
}

function StepChips({ step, areaIds, areas }) {
  const qid = STEP_QUESTION_ID[step] || null;
  const q = qid ? questionById(qid) : null;
  const ids = Array.isArray(areaIds) ? areaIds : [];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 'clamp(12px,.9vw,14px)' }} data-step-chips={step}>
      {q ? <span style={chip} data-alan-question={qid}>Alan&apos;s question: {q.label}</span> : null}
      {ids.map((aid) => {
        const meta = areaById(aid);
        const raw = areas?.ja?.(aid) || {};
        const v = judgementVerdict(raw);
        return (
          <span key={aid} style={v.main ? chipMain : chip}>
            {meta?.name || aid} {v.icon} {v.label.toLowerCase()}
          </span>
        );
      })}
    </div>
  );
}

function AwaitingIntention({ row, images, onDone }) {
  const [choices, setChoices] = useState([]);
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [err, setErr] = useState('');
  const [elapsed, setElapsed] = useState(0);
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
      <a href="/tools/photo-critique" style={{ fontSize: 'clamp(14px,1.05vw,17px)', textDecoration: 'none', color: ORANGE }}>← New critique</a>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
        {thumb ? (
          <img src={thumb} alt="" style={{ width: 'min(320px,90vw)', height: 'auto', maxHeight: '70vh', objectFit: 'contain', borderRadius: 12, display: 'block' }} />
        ) : null}
        <div style={{ flex: '1 1 280px' }}>
          <h1 style={{ margin: 0, fontSize: 'clamp(24px,2vw,32px)' }}>Choose an intention</h1>
          <p style={{ margin: '8px 0 0', color: '#cbd5e1' }}>Pick the one closest to what made you stop, or write your own</p>
        </div>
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
              border: isSel ? `2px solid ${ORANGE_DK}` : '1px solid #1f2937',
              background: isSel ? '#1c1408' : '#111827',
              borderRadius: 10, padding: '14px 18px', color: dim ? '#cbd5e1' : '#f9fafb',
              opacity: dim ? 0.4 : 1, cursor: busy ? 'default' : 'pointer', font: 'inherit', fontSize: 'clamp(14px,1.05vw,17px)'
            }}
          >
            {isSel ? <span style={{ color: ORANGE_DK, fontWeight: 800 }}>✓</span> : null}
            <span><strong style={{ color: isSel ? ORANGE : undefined }}>{i + 1}.</strong> {c}</span>
            {isSel ? <span style={{ marginLeft: 'auto', fontSize: 12, color: ORANGE, fontWeight: 700 }}>YOUR CHOICE</span> : null}
          </button>
        );
      })}
      <label style={{ fontSize: 'clamp(13px,1vw,16px)', color: '#9ca3af', opacity: busy ? 0.4 : 1 }}>Or write my own</label>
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
          background: busy || !own.trim() ? 'transparent' : ORANGE_DK,
          color: busy || !own.trim() ? '#9ca3af' : '#0b0f14',
          borderColor: busy || !own.trim() ? '#374151' : ORANGE_DK,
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
              background: ORANGE_DK,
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
    </div>
  );
}

const NOTE_MAX = 1000;
const FEEDBACK_OPTIONS = [
  ['yes', 'Yes, spot on'],
  ['partly', 'Partly'],
  ['not_really', 'Not really']
];

function noteTextareaStyle() {
  return {
    width: '100%', background: '#0b0f14', color: '#f9fafb', border: '1px solid #1f2937',
    borderRadius: 10, padding: 12, font: 'inherit', boxSizing: 'border-box', resize: 'vertical'
  };
}

function FeedbackButtons({ feedback, answerSaving, onPick }) {
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
      {FEEDBACK_OPTIONS.map(([v, label]) => {
        const saving = answerSaving === v;
        const selected = feedback === v && !answerSaving;
        return (
          <button
            key={v}
            type="button"
            disabled={!!answerSaving}
            onClick={() => onPick(v)}
            style={{
              ...outlineBtnSm,
              opacity: answerSaving && !saving ? 0.55 : 1,
              cursor: answerSaving ? 'wait' : 'pointer',
              borderColor: selected || saving ? ORANGE_DK : '#374151',
              color: selected || saving ? ORANGE : '#f9fafb'
            }}
          >
            {saving ? 'Saving…' : label}
          </button>
        );
      })}
    </div>
  );
}

function SavedNote({ note, onEdit }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: '#e5e7eb', background: '#0b0f14', border: '1px solid #1f2937', borderRadius: 10, padding: 12 }}>
        {note}
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 13, color: '#86efac' }}>Thanks — Alan will review this</span>
        <button type="button" onClick={onEdit} style={{ background: 'transparent', border: 0, color: ORANGE, cursor: 'pointer', padding: 0, fontSize: 13, textDecoration: 'underline' }}>Edit</button>
      </div>
    </div>
  );
}

function NoteEditor({ note, setNote, noteState, onSend }) {
  const over = note.length > NOTE_MAX;
  const sending = noteState === 'sending';
  return (
    <div className="ar-pc-note-editor" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label htmlFor="ar-pc-note" style={{ fontSize: 'clamp(14px,1.05vw,17px)', color: '#cbd5e1' }}>
        What did it miss or get wrong? (optional, Alan reads every one)
      </label>
      <textarea
        id="ar-pc-note"
        rows={4}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        disabled={sending}
        style={{ ...noteTextareaStyle(), borderColor: over ? '#f87171' : '#1f2937', opacity: sending ? 0.6 : 1 }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={sending || over}
          onClick={onSend}
          style={{
            ...outlineBtnSm,
            background: sending || over ? 'transparent' : ORANGE_DK,
            color: sending || over ? '#9ca3af' : '#0b0f14',
            borderColor: sending || over ? '#374151' : ORANGE_DK,
            fontWeight: 700,
            cursor: sending || over ? 'default' : 'pointer'
          }}
        >
          {sending ? 'Sending…' : 'Send'}
        </button>
        <span style={{ fontSize: 12, color: over ? '#f87171' : '#9ca3af' }}>{note.length} / {NOTE_MAX}</span>
        {over ? <span style={{ fontSize: 12, color: '#f87171' }}>Please shorten to {NOTE_MAX} characters or fewer.</span> : null}
        {noteState === 'error' ? <span style={{ fontSize: 12, color: '#fca5a5' }}>Couldn&apos;t send — try again</span> : null}
      </div>
    </div>
  );
}

function FeedbackCard({ id, initialFeedback, initialNote }) {
  const [feedback, setFeedback] = useState(initialFeedback || '');
  const [note, setNote] = useState(initialNote || '');
  const [savedNote, setSavedNote] = useState(initialNote || '');
  const [answerSaving, setAnswerSaving] = useState(false);
  const [answerErr, setAnswerErr] = useState('');
  const [noteState, setNoteState] = useState('idle');
  const [editing, setEditing] = useState(!initialNote);

  const showBox = feedback === 'partly' || feedback === 'not_really';

  async function post(body) {
    await ensureSession();
    const headers = await authHeaders();
    const res = await fetch(`/api/photo-critique/${id}/feedback`, {
      method: 'POST', headers, body: JSON.stringify(body)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Couldn't save (${res.status})`);
    return json;
  }

  async function pickAnswer(value) {
    if (answerSaving) return;
    setAnswerSaving(value);
    setAnswerErr('');
    try {
      await post({ member_feedback: value });
      setFeedback(value);
      if (value !== 'yes' && !savedNote) { setEditing(true); setNoteState('idle'); }
    } catch (_e) {
      setAnswerErr("Couldn't save — try again");
    } finally {
      setAnswerSaving(false);
    }
  }

  async function sendNote() {
    const text = note.trim();
    if (noteState === 'sending' || text.length > NOTE_MAX) return;
    setNoteState('sending');
    try {
      await post({ member_feedback: feedback, note: text });
      setNote(text);
      setSavedNote(text);
      setEditing(false);
      setNoteState('saved');
    } catch (_e) {
      setNoteState('error');
    }
  }

  return (
    <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <p style={{ margin: 0, fontSize: 'clamp(14px,1.05vw,17px)' }}>Was this critique useful?</p>
          {answerErr ? <p style={{ margin: '6px 0 0', fontSize: 13, color: '#fca5a5' }}>{answerErr}</p> : null}
        </div>
        <FeedbackButtons feedback={feedback} answerSaving={answerSaving} onPick={pickAnswer} />
      </div>
      {showBox ? (
        (!editing && savedNote)
          ? <SavedNote note={savedNote} onEdit={() => { setNote(savedNote); setEditing(true); setNoteState('idle'); }} />
          : <NoteEditor note={note} setNote={setNote} noteState={noteState} onSend={sendNote} />
      ) : null}
    </div>
  );
}

const REEDIT_STATUS = {
  fixed: 'fixed',
  largely_fixed: 'largely fixed',
  partly: 'partly',
  not_yet: 'not yet'
};

function fmtDay(d) {
  return d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
}

function PairCell({ src, cap, onOpen }) {
  if (!src) return <div><div style={{ aspectRatio: '3 / 2', background: '#1f2937', borderRadius: 10 }} /><p className="ar-pc-cap">{cap}</p></div>;
  return (
    <div>
      <button type="button" onClick={() => onOpen({ src, label: cap })} style={{ padding: 0, border: 0, background: 'transparent', cursor: 'pointer', width: '100%', display: 'block' }}>
        <img src={src} alt={cap} style={{ width: '100%', aspectRatio: '3 / 2', objectFit: 'cover', borderRadius: 10, display: 'block', background: '#0b0f14' }} />
      </button>
      <p className="ar-pc-cap" style={{ margin: '6px 0 0', fontSize: 12, letterSpacing: '.06em', textTransform: 'uppercase', color: '#9ca3af' }}>{cap}</p>
    </div>
  );
}

function ReeditPair({ before, beforeDate, after, afterDate, onOpen }) {
  return (
    <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 18 }}>
      <div className="ar-pc-pair" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <PairCell src={before} cap={`Before · ${fmtDay(beforeDate)}`} onOpen={onOpen} />
        <PairCell src={after} cap={`Re-edit · ${fmtDay(afterDate)}`} onOpen={onOpen} />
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

function SinceFirstVersion({ cmp }) {
  const status = REEDIT_STATUS[cmp.parent_issue_status] || cmp.parent_issue_status;
  return (
    <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 18 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 'clamp(18px,1.5vw,22px)', color: '#f9fafb' }}>Since your first version</h2>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: '#9ca3af' }}>
        Judged against the same intention. Your first critique&apos;s main issue was: <i>{cmp.parent_issue_summary}</i>
      </p>
      <div className="ar-pc-tech" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 12 }}>
        <SinceColumn title="✓ What improved" color="#22c55e" items={cmp.improved} />
        <SinceColumn title="! Still holding it back" color="#f59e0b" items={cmp.still_holding} />
        <SinceColumn title="→ One next step" color={ORANGE} items={[cmp.next_step]} />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <span style={{ border: '1px solid #374151', borderRadius: 999, padding: '3px 10px', fontSize: 12, color: '#cbd5e1' }}>Main issue from first critique: <b style={{ color: '#22c55e' }}>{status}</b></span>
        <span style={{ border: '1px solid #374151', borderRadius: 999, padding: '3px 10px', fontSize: 12, color: '#cbd5e1' }}>Edits tried: {cmp.edits_tried} of {cmp.edits_total}</span>
      </div>
    </div>
  );
}

export default function PhotoCritiqueDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showCrops, setShowCrops] = useState(true);
  const showCropsRef = useRef(true);
  const [lightbox, setLightbox] = useState(null);
  showCropsRef.current = showCrops;

  async function load() {
    if (!id) return;
    try {
      const token = await ensureSession();
      const headers = await authHeaders();
      if (!headers.Authorization) {
        if (!hasCritiqueHandoffAttempted()) {
          markCritiqueHandoffAttempted();
          beginCritiqueHandoff(window.location.href);
          return;
        }
        setError('Please log in to the Academy');
        return;
      }
      const res = await fetch(`/api/photo-critique/${id}`, { headers });
      if (res.status === 401) {
        if (!hasCritiqueHandoffAttempted()) {
          markCritiqueHandoffAttempted();
          beginCritiqueHandoff(window.location.href);
          return;
        }
        setError('Please log in to the Academy');
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load');
      if (token || headers.Authorization) clearCritiqueHandoffAttempted();
      setData(json);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    if (!router.isReady) return;
    if (router.query.session) {
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  useEffect(() => { load(); }, [id]);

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

  if (error) {
    return (
      <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', padding: 40 }}>
        <p style={{ color: '#f87171' }}>{error}</p>
        {error.includes('log in') ? (
          <a href={critiqueHandoffHref(typeof window !== 'undefined' ? window.location.href : undefined)} style={{ color: ORANGE }}>
            Log in to the Academy
          </a>
        ) : null}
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
  const photo = images.display || images.working || images.thumb;

  if (row.status === 'awaiting_intention') {
    return (
      <>
        <Head><title>Choose intention | Alan Ranger Academy</title></Head>
        <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", padding: '40px 24px', boxSizing: 'border-box' }}>
          <div style={{ width: 'min(1440px, 94vw)', margin: '0 auto', fontSize: 'clamp(15px, 1.15vw, 18px)', lineHeight: 1.6 }}>
            <AwaitingIntention
              row={row}
              images={images}
              onDone={() => router.replace(`/tools/photo-critique/${id}`).then(() => load())}
            />
          </div>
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

  return (
    <>
      <Head>
        <title>{c.title || 'Critique'} | Alan Ranger Academy</title>
        <style>{`
          html,body{margin:0;background:#0b0f14}
          a{color:${ORANGE};text-decoration:none}a:hover{color:${ORANGE_DK}}
          a.ar-pc-step-chip:hover{filter:brightness(1.15)}
          button{font:inherit}
          @media (max-width:700px){
            .ar-pc-hero{flex-direction:column !important;align-items:flex-start !important}
            .ar-pc-hero-img{width:100% !important;height:auto !important;max-height:70vh !important;max-width:100% !important;object-fit:contain !important}
            .ar-pc-glance{grid-template-columns:1fr !important}
            .ar-pc-glance a{border-right:0 !important;border-bottom:1px solid #4b5563}
            .ar-pc-fw{flex-direction:column !important}
            .ar-pc-take{grid-template-columns:1fr !important}
            .ar-pc-tech{grid-template-columns:1fr !important}
            .ar-pc-pair{grid-template-columns:1fr !important}
          }
          @media print{
            .ar-pc-crops > *:not(summary),
            .ar-pc-meas > *:not(summary){display:block !important}
            .ar-pc-crops summary,.ar-pc-meas summary{display:list-item}
            .ar-pc-note-editor{display:none !important}
          }
        `}</style>
      </Head>
      <div style={{ minHeight: '100vh', background: '#0b0f14', color: '#f9fafb', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", padding: '40px 24px', boxSizing: 'border-box' }}>
        <div style={{ width: 'min(1440px, 94vw)', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 28, fontSize: 'clamp(15px, 1.15vw, 18px)', lineHeight: 1.6, color: '#e5e7eb' }}>
          <a href="/tools/photo-critique" style={{ fontSize: 'clamp(14px,1.05vw,17px)', textDecoration: 'none', color: ORANGE }}>← New critique</a>

          {data.parent && c.comparison ? (
            <>
              <ReeditPair
                before={data.parent.image}
                beforeDate={data.parent.created_at}
                after={photo}
                afterDate={row.created_at}
                onOpen={setLightbox}
              />
              <SinceFirstVersion cmp={c.comparison} />
            </>
          ) : null}

          <div className="ar-pc-hero" style={{ display: 'flex', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {photo ? (
              <img
                className="ar-pc-hero-img"
                src={photo}
                alt=""
                style={{
                  width: 'min(480px, 36vw)',
                  height: 'auto',
                  maxHeight: '70vh',
                  objectFit: 'contain',
                  borderRadius: 12,
                  flex: '0 0 auto',
                  display: 'block',
                  background: '#0b0f14'
                }}
              />
            ) : (
              <div style={{ width: 'min(480px, 36vw)', aspectRatio: '3 / 2', background: '#1f2937', borderRadius: 12 }} />
            )}
            <div style={{ flex: '1 1 400px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 'clamp(13px,1vw,16px)', letterSpacing: '0.08em', textTransform: 'uppercase', color: ORANGE, fontWeight: 600 }}>
                Your critique · {dateLabel}
              </p>
              <h1 style={{ margin: 0, fontSize: 'clamp(17px,1.3vw,21px)', lineHeight: 1.3, fontWeight: 600, color: '#cbd5e1' }}>
                {c.title || 'Your critique'}
              </h1>
              {intention ? (
                <div style={{
                  margin: '6px 0 4px',
                  background: '#111827',
                  border: `1px solid ${ORANGE_DK}`,
                  borderRadius: 12,
                  padding: '16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8
                }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'clamp(12px,.9vw,14px)', letterSpacing: '.08em', textTransform: 'uppercase', color: ORANGE, fontWeight: 700 }}>
                      Judged against your intention
                    </span>
                    {(() => {
                      const src = row.intention_source;
                      if (!src) return null;
                      let tag = 'Your own words';
                      const m = String(src).match(/^suggested_([123])$/);
                      if (m) tag = `Suggested by the critique · you chose option ${m[1]}`;
                      else if (src === 'own_upload' || src === 'own_written') tag = 'Your own words';
                      else return null;
                      return (
                        <span style={{ fontSize: 'clamp(12px,.9vw,14px)', border: '1px solid #374151', borderRadius: 999, padding: '2px 10px', color: '#cbd5e1' }}>
                          {tag}
                        </span>
                      );
                    })()}
                  </div>
                  <p style={{ margin: 0, fontSize: 'clamp(19px,1.6vw,26px)', lineHeight: 1.35, fontWeight: 700, color: '#f9fafb' }}>
                    &ldquo;{intention}&rdquo;
                  </p>
                  <p style={{ margin: 0, fontSize: 'clamp(13px,1vw,15px)', color: '#9ca3af' }}>
                    Everything below is judged against this.
                  </p>
                </div>
              ) : null}
              <p style={{ margin: 0, color: '#cbd5e1' }}>
                Alan judges every photograph in three stages, in this order: what you{' '}
                <strong style={{ color: ORANGE }}>saw</strong>, whether that{' '}
                <strong style={{ color: ORANGE }}>feeling</strong> reaches the viewer, and whether the{' '}
                <strong style={{ color: ORANGE }}>technique</strong> helps or gets in the way. Read down the page.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p style={{ margin: 0, fontSize: 'clamp(12px,.9vw,14px)', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9ca3af', fontWeight: 700 }}>At a glance</p>
            <div className="ar-pc-glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
              {['see', 'feel', 'technique'].map((k, i) => {
                const st = c.at_a_glance?.[k] || {};
                const meta = GLANCE_META[k];
                const v = stageVerdictFromAreas(k, areasById, c.technique_lines);
                return (
                  <a
                    key={k}
                    href={meta.href}
                    style={{
                      padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 6, minHeight: '100%',
                      borderRight: i < 2 ? '1px solid #4b5563' : undefined, textDecoration: 'none', color: '#e5e7eb'
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 'clamp(18px,1.5vw,24px)', fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                        {meta.title}{meta.arrow ? <span style={{ color: '#6b7280', fontWeight: 400 }}> →</span> : null}
                      </span>
                      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4, justifyContent: 'flex-end', flexShrink: 0 }}>
                        {(meta.stepNums || []).map((n) => <StepChip key={n} n={n} areasById={areasById} />)}
                      </span>
                    </span>
                    <span style={{ fontSize: 'clamp(13px,1vw,16px)', color: '#9ca3af' }}>{meta.sub}</span>
                    <span style={{ flex: 1 }}>{st.sentence || ''}</span>
                    <span style={{
                      marginTop: 10, paddingTop: 12, borderTop: '1px solid #4b5563',
                      fontSize: 'clamp(16px,1.25vw,20px)', fontWeight: 700
                    }}>
                      <span style={{ color: '#f9fafb' }}>Verdict:</span>{' '}
                      <span style={{ color: v.color }}>{v.icon} {v.label}</span>
                    </span>
                  </a>
                );
              })}
            </div>
          </div>

          <p style={{ margin: '8px 0 0', fontSize: 'clamp(12px,.9vw,14px)', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9ca3af', fontWeight: 700 }}>
            Your photo through Alan&apos;s framework: the headline
          </p>
          <div className="ar-pc-fw" style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
            <div style={{ flex: '1 1 360px', background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(17px,1.3vw,21px)', fontWeight: 700, color: '#f9fafb' }}>Four questions Alan asks of every photo</h2>
              <p style={{ margin: 0, fontSize: 'clamp(13px,1vw,16px)', color: '#9ca3af' }}>Ask these yourself next time, before you press the shutter.</p>
              <div className="ar-pc-take" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {FOUR_QUESTIONS.map((q, i) => {
                  const raw = fw.fq(q.id, i);
                  const steps = normalizeSteps(raw, q.defaultSteps);
                  return (
                    <div key={q.id} style={{ background: '#0b0f14', border: '1px solid #1f2937', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 4, color: '#e5e7eb' }}>
                      <span style={{ fontSize: 'clamp(14px,1.05vw,17px)', fontWeight: 700, color: ORANGE }}>{q.label}</span>
                      <span style={{ fontSize: 'clamp(13px,1vw,16px)' }}>{raw.answer || ''}</span>
                      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {steps.map((n) => <StepChip key={n} n={n} areasById={areasById} />)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div style={{ flex: '1 1 360px', background: '#111827', border: '1px solid #1f2937', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(17px,1.3vw,21px)', fontWeight: 700, color: '#f9fafb' }}>The four judgement areas</h2>
              <p style={{ margin: 0, fontSize: 'clamp(13px,1vw,16px)', color: '#9ca3af' }}>How your photo did in each area Alan judges.</p>
              <div className="ar-pc-take" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, fontSize: 'clamp(13px,1vw,16px)' }}>
                {JUDGEMENT_AREAS.map((area, i) => {
                  const raw = fw.ja(area.id, i);
                  const v = judgementVerdict(raw);
                  const steps = normalizeSteps(raw, area.defaultSteps);
                  return (
                    <div
                      key={area.id}
                      style={{
                        background: '#0b0f14',
                        border: v.main ? `1px solid ${STATUS.main}` : '1px solid #1f2937',
                        borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 4,
                        color: '#cbd5e1'
                      }}
                    >
                      <strong style={{ color: v.main ? STATUS.main : '#f9fafb', fontSize: 'clamp(14px,1.05vw,17px)' }}>{area.name}</strong>
                      <span style={{ color: '#9ca3af' }}>{area.prompt}</span>
                      <span>
                        <span style={{ color: v.color, fontWeight: 700 }}>{v.icon} {v.label}.</span>{' '}
                        {raw.answer || ''}
                      </span>
                      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {steps.map((n) => <StepChip key={n} n={n} areasById={areasById} />)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <p style={{ margin: '8px 0 0', fontSize: 'clamp(12px,.9vw,14px)', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9ca3af', fontWeight: 700 }}>Your review, step by step</p>

          <section id="see" style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ background: '#161f2e', borderBottom: '1px solid #1f2937', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(20px,1.6vw,26px)', fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                SEE <span style={{ fontSize: 'clamp(14px,1.05vw,17px)', fontWeight: 400, letterSpacing: 0, color: '#cbd5e1' }}>· {GLANCE_META.see.stageSub}</span>
              </h2>
              {(() => {
                const v = stageVerdictFromAreas('see', areasById, c.technique_lines);
                return <span style={{ fontSize: 'clamp(16px,1.2vw,19px)', fontWeight: 700, color: v.color }}>{v.icon} {v.label}: {c.at_a_glance?.see?.sentence || ''}</span>;
              })()}
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <StepHeading n={1} title="What you were after" areasById={areasById} />
                <BodyBullets text={step1Body} />
                <WhyLesson why={c.step1?.why_it_matters} lessonId={c.step1?.lesson_id} />
                <StepChips step={1} areaIds={c.step1?.area_ids} areas={fw} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <StepHeading n={2} title="Where the eye goes" areasById={areasById} />
                <BodyBullets text={c.step2?.body} />
                <MeasurementsBox lines={[c.step2?.detail]} />
                <WhyLesson why={c.step2?.why_it_matters} lessonId={c.step2?.lesson_id} />
                <StepChips step={2} areaIds={c.step2?.area_ids} areas={fw} />
              </div>
            </div>
          </section>

          <section id="feel" style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ background: '#161f2e', borderBottom: '1px solid #1f2937', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(20px,1.6vw,26px)', fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                FEEL <span style={{ fontSize: 'clamp(14px,1.05vw,17px)', fontWeight: 400, letterSpacing: 0, color: '#cbd5e1' }}>· {GLANCE_META.feel.stageSub}</span>
              </h2>
              {(() => {
                const v = stageVerdictFromAreas('feel', areasById, c.technique_lines);
                return <span style={{ fontSize: 'clamp(16px,1.2vw,19px)', fontWeight: 700, color: v.color }}>{v.icon} {v.label}: {c.at_a_glance?.feel?.sentence || ''}</span>;
              })()}
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <StepHeading n={3} title="What's working" areasById={areasById} />
                <BodyBullets text={c.step3?.body} />
                <WhyLesson why={c.step3?.why_it_matters} lessonId={c.step3?.lesson_id} />
                <StepChips step={3} areaIds={c.step3?.area_ids} areas={fw} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: '#0b0f14', border: `1px solid ${STATUS.main}`, borderRadius: 10, padding: 16 }}>
                <StepHeading n={4} title="The one thing holding it back" areasById={areasById} />
                <BodyBullets text={c.step4?.body} />
                <MeasurementsBox lines={[c.step4?.detail]} />
                <WhyLesson why={c.step4?.why_it_matters} lessonId={c.step4?.lesson_id} />
                <StepChips step={4} areaIds={c.step4?.area_ids} areas={fw} />
              </div>
            </div>
          </section>

          <section id="technique" style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ background: '#161f2e', borderBottom: '1px solid #1f2937', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(20px,1.6vw,26px)', fontWeight: 800, letterSpacing: '0.06em', color: ORANGE }}>
                TECHNIQUE <span style={{ fontSize: 'clamp(14px,1.05vw,17px)', fontWeight: 400, letterSpacing: 0, color: '#cbd5e1' }}>· {GLANCE_META.technique.stageSub}</span>
              </h2>
              {(() => {
                const v = stageVerdictFromAreas('technique', areasById, c.technique_lines);
                return <span style={{ fontSize: 'clamp(16px,1.2vw,19px)', fontWeight: 700, color: v.color }}>{v.icon} {v.label}: {c.at_a_glance?.technique?.sentence || ''}</span>;
              })()}
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 'clamp(16px,1.2vw,19px)', color: '#f9fafb' }}>Technique check</h3>
                <ul className="ar-pc-tech" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px 20px', fontSize: 'clamp(14px,1.05vw,17px)', color: '#cbd5e1' }}>
                  {(c.technique_lines || []).map((line, i) => {
                    const limitWord = /\b(limit|limits|limited|too small|can'?t judge|cannot judge|muted|lacks|no true)\b/i.test(String(line?.text || ''));
                    const ok = line?.ok === true && !limitWord;
                    return (
                      <li key={i} style={{ display: 'flex', gap: 10 }} data-tech-ok={ok ? '1' : '0'}>
                        <span style={{ color: ok ? STATUS.ok : STATUS.warn, fontWeight: 700 }}>{ok ? '✓' : '!'}</span>
                        <span style={{ color: '#cbd5e1' }}>{line.text}</span>
                      </li>
                    );
                  })}
                </ul>
                <MeasurementsBox
                  lines={(c.technique_lines || []).map((line) => {
                    const limitWord = /\b(limit|limits|limited|too small|can'?t judge|cannot judge|muted|lacks|no true)\b/i.test(String(line?.text || ''));
                    const ok = line?.ok === true && !limitWord;
                    return line?.detail ? `${ok ? '✓' : '!'} ${line.detail}` : '';
                  })}
                />
                {crops.length ? (
                  <details
                    className="ar-pc-crops"
                    style={{ fontSize: 'clamp(13px,1vw,16px)', color: '#9ca3af' }}
                    open={showCrops}
                    onToggle={(e) => setShowCrops(e.target.open)}
                  >
                    <summary style={{ cursor: 'pointer', color: '#cbd5e1' }}>
                      {showCrops ? '▾' : '▸'} See the 100% detail crops we checked
                    </summary>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 250px))', gap: 12, marginTop: 10 }}>
                      {crops.map((cr) => (
                        <button
                          key={cr.i}
                          type="button"
                          onClick={() => setLightbox(cr)}
                          style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer', color: '#9ca3af' }}
                        >
                          <img src={cr.src} alt={cr.label} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 4, display: 'block' }} />
                          <span style={{ fontSize: 12, display: 'block', marginTop: 4 }}>{cr.label}</span>
                        </button>
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <StepHeading n={5} title="Improve this photograph: edits, in order" areasById={areasById} />
                <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(c.edits || []).map((e, i) => <li key={i}>{e}</li>)}
                </ol>
                <StepChips step={5} areaIds={['review_refinement']} areas={fw} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, background: '#0b0f14', border: '1px solid #1f2937', borderRadius: 10, padding: 16 }}>
                <h3 style={{ margin: 0, fontSize: 'clamp(16px,1.2vw,19px)', color: '#f9fafb' }}>Next time you shoot</h3>
                <p style={{ margin: 0 }}>{c.next_time_habit}</p>
              </div>
              <p style={{ margin: 0, fontSize: 'clamp(14px,1.05vw,17px)', color: '#9ca3af' }}>
                Then judge your re-edit against the same intention: does it come through first?
              </p>
            </div>
          </section>

          <FeedbackCard
            key={row.id}
            id={id}
            initialFeedback={row.member_feedback || ''}
            initialNote={row.member_feedback_note || ''}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <a href={`/tools/photo-critique?parent=${id}`} style={{ background: ORANGE_DK, color: '#0b0f14', border: 0, borderRadius: 10, fontSize: 'clamp(14px,1.05vw,17px)', fontWeight: 700, padding: '12px 22px', minHeight: 44, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              Upload my re-edit
            </a>
            <a href="https://www.alanranger.com/book-a-photography-course-near-me" style={outlineBtn}>Book a 1-2-1 on this photo</a>
            <button type="button" onClick={() => window.print()} style={outlineBtn}>Download as PDF</button>
          </div>
        </div>
      </div>
      {lightbox ? (
        <div
          role="dialog"
          onClick={() => setLightbox(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 24 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: '90vw', maxHeight: '90vh', textAlign: 'center' }}>
            <img src={lightbox.src} alt={lightbox.label} style={{ maxWidth: '90vw', maxHeight: '80vh', borderRadius: 8 }} />
            <p style={{ color: '#cbd5e1', marginTop: 12 }}>{lightbox.label}</p>
            <button type="button" onClick={() => setLightbox(null)} style={{ ...outlineBtnSm, marginTop: 8 }}>Close</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
