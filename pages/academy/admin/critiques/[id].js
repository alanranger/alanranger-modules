import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../../components/admin/AdminTabs';
import {
  adminFetch, asArray, getAdminSession,
  readAdminReviewDraft, writeAdminReviewDraft, clearAdminReviewDraft
} from '../../../../lib/photo-critique/client-session';
import { GAP_TAGS, GAP_TAG_TIPS, ADMIN_TIPS, gbp, ukDateTime, feedbackMeta } from '../../../../lib/photo-critique/critique-ui';
import { formatCritiqueWhen } from '../../../../lib/photo-critique/critique-time';
import {
  STATUS,
  step2Points,
  step3Points,
  techniqueLineDisplay
} from '../../../../lib/photo-critique/result-framework';
import { PhotoWithMarkers, MarkerBadge } from '../../../../components/photo-critique/PhotoZoom';
import { buildMarkers, markerKeyForRow } from '../../../../lib/photo-critique/markers';
import {
  filterReviewQueue,
  nextUnreviewedAfter,
  prevUnreviewed,
  queueQuery
} from '../../../../lib/photo-critique/review-queue';
import { feedbackPoints } from '../../../../lib/photo-critique/member-feedback';
import { circGlyph, normalizeAnnotations, removeShape } from '../../../../lib/photo-critique/circle-edit';
import { splitSentences } from '../../../../lib/photo-critique/critique-text';
import CritiqueInlineText from '../../../../components/photo-critique/CritiqueInlineText';
import ShareLinkControl from '../../../../components/photo-critique/ShareLinkControl';
import LoadStatus from '../../../../components/admin/LoadStatus';

const FONT = 'Arial, Helvetica, sans-serif';
const CARD = {
  background: 'var(--ar-card)', border: '1px solid var(--ar-border)', borderRadius: 12,
  padding: 16, marginBottom: 0, fontFamily: FONT, fontSize: 15
};
const H2 = {
  fontSize: 12, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--ar-text-muted)',
  margin: '0 0 10px', fontWeight: 700, fontFamily: FONT
};
const OUTLINE = {
  background: 'transparent', color: 'var(--ar-text)', border: '1px solid var(--ar-border)',
  borderRadius: 8, padding: '8px 14px', fontWeight: 600, fontSize: 14, textDecoration: 'none',
  display: 'inline-block', cursor: 'pointer', fontFamily: FONT
};
const PREVIEW = 3;

function routeLabel(route, source) {
  const m = String(source || '').match(/^suggested_([123])$/);
  if (m) return `Route B, option ${m[1]}`;
  if (route === 'B') return 'Route B';
  return 'Route A';
}

function sourceTag(source) {
  const m = String(source || '').match(/^suggested_([123])$/);
  if (m) return `suggested · option ${m[1]}`;
  return 'own words';
}

function useReviewList(batch) {
  const [items, setItems] = useState([]);
  const refresh = async () => {
    try {
      const r = await adminFetch('/api/admin/critiques?view=queue');
      const d = await r.json().catch(() => ({}));
      const next = asArray(d.items);
      setItems(next);
      return next;
    } catch (_e) {
      return items;
    }
  };
  useEffect(() => { refresh().catch(() => {}); }, [batch]);
  const toReview = useMemo(() => filterReviewQueue(items, { batch }), [items, batch]);
  return { toReview, refresh };
}

function hrefWithQuery(path, q) {
  const qs = new URLSearchParams(q || {}).toString();
  return qs ? `${path}?${qs}` : path;
}

function TopBar({ id, toReview, session, query, skipIds }) {
  const live = toReview.filter((i) => i.id === id || !skipIds?.has?.(i.id));
  const idx = live.findIndex((i) => i.id === id);
  const prev = prevUnreviewed(live, id);
  const next = nextUnreviewedAfter(live, id, skipIds);
  const q = queueQuery(query);
  const memberUrl = session
    ? `/tools/photo-critique/${id}?session=${encodeURIComponent(session)}`
    : `/tools/photo-critique/${id}`;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, fontFamily: FONT }}>
      <div>
        <Link href={hrefWithQuery('/academy/admin/critiques', q)} style={{ color: '#E57200' }}>← Back to review list</Link>
        {idx >= 0 ? <span style={{ fontSize: 12, color: 'var(--ar-text-muted)', marginLeft: 10 }}>{idx + 1} of {toReview.length} to review</span> : null}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Link href={prev ? hrefWithQuery(`/academy/admin/critiques/${prev.id}`, q) : '#'} title={ADMIN_TIPS.previous} style={{ ...OUTLINE, opacity: prev ? 1 : 0.4, pointerEvents: prev ? 'auto' : 'none' }}>‹ Previous</Link>
        <Link href={next && next.id !== id ? hrefWithQuery(`/academy/admin/critiques/${next.id}`, q) : '#'} title={ADMIN_TIPS.next} style={{ ...OUTLINE, opacity: next && next.id !== id ? 1 : 0.4, pointerEvents: next && next.id !== id ? 'auto' : 'none' }}>Next ›</Link>
        <a href={memberUrl} target="_blank" rel="noopener noreferrer" title={ADMIN_TIPS.openMember} style={OUTLINE}>Open member view in new tab ↗</a>
        <ShareLinkControl critiqueId={id} useAdminFetch />
      </div>
    </div>
  );
}

function StatusIc({ kind }) {
  const map = {
    ok: { bg: STATUS.ok, icon: '✓' },
    warn: { bg: STATUS.warn, icon: '!' },
    main: { bg: STATUS.main, icon: '!' },
    unknown: { bg: STATUS.mute, icon: '?' }
  };
  const m = map[kind] || map.unknown;
  return (
    <span style={{
      width: 17, height: 17, borderRadius: '50%', display: 'inline-flex', alignItems: 'center',
      justifyContent: 'center', fontSize: 10, fontWeight: 700, color: kind === 'unknown' ? '#e5e7eb' : '#0b0f14',
      background: m.bg, flex: '0 0 17px', marginTop: 2
    }}>{m.icon}</span>
  );
}

function PhotoCard({
  photo, annotations, setAnnotations, memberCircles = [], critique,
  highlightId, openMarkerId, openNonce, findingMarks, onFindingMark, onMarkerActivate, onMarkerOpenChange
}) {
  const [selected, setSelected] = useState(null);
  const photoRef = useRef(null);
  return (
    <div style={CARD} ref={photoRef} data-testid="admin-photo-markers">
      <PhotoWithMarkers
        src={photo}
        critique={critique}
        title="Circle what it missed"
        markCard
        findingMarks={findingMarks}
        onFindingMark={onFindingMark}
        highlightId={highlightId}
        openMarkerId={openMarkerId}
        openNonce={openNonce}
        onMarkerActivate={onMarkerActivate}
        onMarkerOpenChange={onMarkerOpenChange}
        circleEdit={{
          shapes: annotations,
          setShapes: setAnnotations,
          overlayShapes: memberCircles,
          selected,
          onSelect: setSelected,
          allowDraw: true,
          idKind: 'number',
          testId: 'admin-circle-canvas'
        }}
      />
      <p style={{ fontSize: 12, color: 'var(--ar-text-muted)', margin: '8px 0 10px' }} title={ADMIN_TIPS.circleCanvas}>
        Drag on empty photo to draw. Click a circle to move or resize (handles). Esc deselects · Delete removes.
      </p>
      {annotations.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {annotations.map((a) => (
            <div key={a.n} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ color: '#E57200', fontWeight: 700, minWidth: 28 }}>{circGlyph(a.n)}</span>
              <input
                value={a.label}
                onChange={(e) => setAnnotations((list) => list.map((x) => (x.n === a.n ? { ...x, label: e.target.value } : x)))}
                placeholder="What's here?"
                title={ADMIN_TIPS.circleLabel}
                style={{ flex: 1, background: '#0b0f14', border: '1px solid var(--ar-border)', borderRadius: 8, color: '#fff', padding: '8px 10px', fontFamily: FONT }}
              />
              <button type="button" aria-label={`Remove circle ${a.n}`} title={ADMIN_TIPS.circleRemove} onClick={() => { setAnnotations((list) => removeShape(list, a.n, 'number')); setSelected(null); }} style={OUTLINE}>✕</button>
            </div>
          ))}
          <button type="button" title={ADMIN_TIPS.circleClear} onClick={() => { setAnnotations([]); setSelected(null); }} style={{ ...OUTLINE, alignSelf: 'flex-start' }}>Clear all</button>
        </div>
      ) : null}
    </div>
  );
}

function buildFindingGroups(c) {
  const groups = [];
  if (c.step4?.body) {
    const nmi = !!c.step4.no_main_issue;
    groups.push({
      key: 'diagnosis',
      label: nmi ? 'Refinements' : 'Diagnosis',
      rows: [{ kind: 'diagnosis', index: 0, text: c.step4.body, statusKind: nmi ? 'ok' : 'main' }]
    });
  }
  const s2 = step2Points(c.step2);
  if (s2.length) {
    groups.push({
      key: 'step2',
      label: `Step 2 · Where the eye goes (${s2.length})`,
      rows: s2.map((p, i) => ({
        kind: 'step2',
        index: i,
        text: p.label ? `${p.label}: ${p.text}` : String(p.text || p),
        statusKind: p.status === 'warn' ? 'warn' : 'ok'
      }))
    });
  }
  const s3 = step3Points(c.step3).map((p) => ({ ...p, status: 'ok' }));
  if (s3.length) {
    groups.push({
      key: 'step3',
      label: `Step 3 · What's working (${s3.length})`,
      rows: s3.map((p, i) => ({
        kind: 'step3',
        index: i,
        text: String(p.text || p),
        statusKind: 'ok'
      }))
    });
  }
  const tech = asArray(c.technique_lines);
  if (tech.length) {
    groups.push({
      key: 'technique',
      label: `Technique check (${tech.length})`,
      rows: tech.map((f, i) => {
        const td = techniqueLineDisplay(f);
        return {
          kind: 'technique',
          index: i,
          text: `${f.text || ''}${f.detail ? ` — ${f.detail}` : ''}`,
          statusKind: td.status === 'unknown' ? 'unknown' : td.status === 'warn' ? 'warn' : 'ok'
        };
      })
    });
  }
  const edits = asArray(c.edits);
  if (edits.length) {
    groups.push({
      key: 'edit',
      label: `Step 5 · Edits (${edits.length})`,
      rows: edits.map((e, i) => ({
        kind: 'edit',
        index: i,
        text: typeof e === 'string' ? e : (e?.text || e?.body || String(e)),
        statusKind: null
      }))
    });
  }
  return groups;
}

function FindingRow({ row, mark, onMark, onCorrection, markerId, markerKind, selected, onSelect }) {
  const [open, setOpen] = useState(false);
  const full = String(row.text || '');
  const sentences = splitSentences(full);
  const long = full.length > 110 || sentences.length > 1;
  const shown = open || !long ? full : (sentences[0] || full);
  const btn = (on, ok) => ({
    width: 30, height: 30, borderRadius: 6, cursor: 'pointer', fontWeight: 700, fontFamily: FONT,
    border: `1px solid ${on ? (ok ? '#22c55e' : '#f87171') : 'var(--ar-border)'}`,
    background: on ? (ok ? '#064e3b' : '#450a0a') : 'transparent',
    color: on ? (ok ? '#6ee7b7' : '#fca5a5') : 'var(--ar-text-muted)'
  });
  return (
    <div
      data-finding-key={`${row.kind}:${row.index}`}
      data-marker-id={markerId || ''}
      style={{
        borderTop: '1px solid var(--ar-border)',
        padding: '6px 0',
        borderRadius: 8,
        outline: selected ? '2px solid #E57200' : 'none',
        background: selected ? 'rgba(229,114,0,.08)' : 'transparent'
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'auto auto auto 1fr', gap: 8, alignItems: 'flex-start' }}>
        <button type="button" aria-label="Agree" title={ADMIN_TIPS.findingAgree} onClick={() => onMark(mark?.mark === 'agree' ? null : 'agree')} style={btn(mark?.mark === 'agree', true)}>✓</button>
        <button type="button" aria-label="Wrong" title={ADMIN_TIPS.findingWrong} onClick={() => onMark(mark?.mark === 'wrong' ? null : 'wrong')} style={btn(mark?.mark === 'wrong', false)}>✗</button>
        {markerId ? (
          <button
            type="button"
            aria-label={`Marker ${markerId}`}
            onClick={() => onSelect?.(markerId)}
            style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer' }}
          >
            <MarkerBadge markerId={markerId} kind={markerKind || 'warn'} />
          </button>
        ) : <span />}
        <button type="button" onClick={() => { setOpen((v) => !v); if (markerId) onSelect?.(markerId); }} style={{ background: 'transparent', border: 0, padding: 0, textAlign: 'left', cursor: long || markerId ? 'pointer' : 'default', color: 'var(--ar-text)', fontFamily: FONT, fontSize: 14 }}>
          <span style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            {row.statusKind && !markerId ? <StatusIc kind={row.statusKind} /> : null}
            {(mark?.comment || mark?.note || mark?.correction) ? (
              <span title="Has comment" style={{ fontSize: 12, marginLeft: 4 }} aria-label="Has comment">💬</span>
            ) : null}
            <span>
              <CritiqueInlineText text={shown} />
              {long && !open ? <span style={{ color: 'var(--ar-text-muted)', fontSize: 12 }}> show more</span> : null}
            </span>
          </span>
        </button>
      </div>
      {mark?.mark === 'wrong' ? (
        <input
          value={mark.comment || mark.note || mark.correction || ''}
          onChange={(e) => onCorrection(e.target.value)}
          placeholder="What's actually true?"
          style={{ width: '100%', marginTop: 8, background: '#0b0f14', border: '1px solid var(--ar-border)', borderRadius: 8, color: '#fff', padding: '8px 10px', boxSizing: 'border-box', fontFamily: FONT }}
        />
      ) : null}
      {(mark?.comment || mark?.note || mark?.correction) && mark?.mark === 'agree' ? (
        <p style={{ margin: '6px 0 0 68px', fontSize: 12, color: '#9ca3af', fontFamily: FONT }}>{mark.comment || mark.note || mark.correction}</p>
      ) : null}
    </div>
  );
}

function FindingsMarksCard({ groups, marks, setMarks, flags, onWrongDiagnosis, byKey, highlightId, onSelectMarker }) {
  const [expanded, setExpanded] = useState({});
  useEffect(() => {
    if (!highlightId) return;
    for (const g of groups) {
      const idx = g.rows.findIndex((row) => byKey?.[markerKeyForRow(row)] === highlightId);
      if (idx >= PREVIEW) setExpanded((e) => ({ ...e, [g.key]: true }));
    }
  }, [highlightId, byKey, groups]);

  function markFor(row) {
    return marks.find((m) => m.kind === row.kind && m.index === row.index) || null;
  }

  function setMark(row, mark) {
    setMarks((prev) => {
      const rest = prev.filter((m) => !(m.kind === row.kind && m.index === row.index));
      if (!mark) return rest;
      const existing = markFor(row);
      const note = existing?.comment || existing?.note || existing?.correction || '';
      const next = { kind: row.kind, index: row.index, text: row.text, mark, note, correction: note, comment: note };
      if (row.kind === 'diagnosis' && mark === 'wrong') onWrongDiagnosis?.();
      return [...rest, next];
    });
  }

  function setCorrection(row, note) {
    setMarks((prev) => prev.map((m) => (m.kind === row.kind && m.index === row.index ? { ...m, note, correction: note, comment: note } : m)));
  }

  function flagMark(i) {
    return marks.find((m) => m.kind === 'flag' && m.index === i) || null;
  }

  function setFlagMark(i, mark, text) {
    setMarks((prev) => {
      const rest = prev.filter((m) => !(m.kind === 'flag' && m.index === i));
      if (!mark) return rest;
      return [...rest, { kind: 'flag', index: i, text, mark, correction: '' }];
    });
  }

  return (
    <div style={CARD}>
      <h2 style={H2}>Its findings: tick or cross each</h2>
      <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--ar-text-muted)' }}>Same marks the member saw. Click a row to expand the full text.</p>
      {groups.map((g) => {
        const open = !!expanded[g.key];
        const visible = open ? g.rows : g.rows.slice(0, PREVIEW);
        const more = g.rows.length - visible.length;
        return (
          <div key={g.key}>
            <div style={{ fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--ar-text-muted)', margin: '10px 0 4px', fontWeight: 700 }}>{g.label}</div>
            {visible.map((row) => {
              const mKey = markerKeyForRow(row);
              const markerId = mKey ? byKey?.[mKey] : null;
              return (
              <FindingRow
                key={`${row.kind}-${row.index}`}
                row={row}
                mark={markFor(row)}
                onMark={(m) => setMark(row, m)}
                onCorrection={(v) => setCorrection(row, v)}
                markerId={markerId}
                markerKind={row.statusKind === 'main' ? 'main' : 'warn'}
                selected={!!markerId && highlightId === markerId}
                onSelect={onSelectMarker}
              />
              );
            })}
            {more > 0 ? (
              <button type="button" onClick={() => setExpanded((e) => ({ ...e, [g.key]: true }))} style={{ background: 'transparent', border: 0, color: 'var(--ar-text-muted)', fontSize: 12, padding: '4px 0', cursor: 'pointer', fontFamily: FONT }}>
                + {more} more
              </button>
            ) : null}
            {open && g.rows.length > PREVIEW ? (
              <button type="button" onClick={() => setExpanded((e) => ({ ...e, [g.key]: false }))} style={{ background: 'transparent', border: 0, color: 'var(--ar-text-muted)', fontSize: 12, padding: '4px 0', cursor: 'pointer', fontFamily: FONT }}>
                Show less
              </button>
            ) : null}
          </div>
        );
      })}
      {!groups.length ? <p style={{ color: 'var(--ar-text-muted)', margin: 0 }}>No findings to mark.</p> : null}

      {flags.length ? (
        <div>
          <div style={{ fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--ar-text-muted)', margin: '14px 0 4px', fontWeight: 700 }}>Checker flags</div>
          {flags.map((f, i) => {
            const fm = flagMark(i);
            const warnBits = asArray(f.warn).map((w) => `[${w.section}] ${w.text}`).join(' · ') || '—';
            const okBits = asArray(f.ok).map((w) => `[${w.section}] ${w.text}`).join(' · ') || '—';
            const label = `${f.feature}${f.subject ? ` · ${f.subject}` : ''}`;
            return (
              <div key={`${f.feature}-${f.subject || i}`} style={{ borderTop: '1px solid var(--ar-border)', padding: '8px 0', fontSize: 14 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                  <StatusIc kind="warn" />
                  <div style={{ flex: 1 }}>
                    <strong>{label}</strong>
                    <div style={{ fontSize: 12, color: 'var(--ar-text-muted)', marginTop: 4 }}>warn: {warnBits}</div>
                    <div style={{ fontSize: 12, color: 'var(--ar-text-muted)' }}>ok: {okBits}</div>
                    <div style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                      <span style={{ color: 'var(--ar-text-muted)' }}>Genuine?</span>
                      <button type="button" title={ADMIN_TIPS.flagGenuineYes} onClick={() => setFlagMark(i, fm?.mark === 'agree' ? null : 'agree', label)} style={{ ...OUTLINE, padding: '4px 8px', borderColor: fm?.mark === 'agree' ? '#22c55e' : 'var(--ar-border)' }}>✓</button>
                      <button type="button" title={ADMIN_TIPS.flagGenuineNo} onClick={() => setFlagMark(i, fm?.mark === 'wrong' ? null : 'wrong', label)} style={{ ...OUTLINE, padding: '4px 8px', borderColor: fm?.mark === 'wrong' ? '#f87171' : 'var(--ar-border)' }}>✗</button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function saveStatusLabel(saveStatus, onRetry) {
  if (saveStatus?.kind === 'saving') return <span style={{ color: '#9ca3af' }}>Saving…</span>;
  if (saveStatus?.kind === 'saved') {
    return <span style={{ color: '#22c55e' }}>Saved ✓ {saveStatus.at || ''}</span>;
  }
  if (saveStatus?.kind === 'error') {
    return (
      <span style={{ color: '#f87171' }} title={saveStatus.message || ''}>
        Not saved.{' '}
        <button type="button" onClick={onRetry} style={{ background: 'none', border: 0, color: '#f87171', textDecoration: 'underline', cursor: 'pointer', font: 'inherit', padding: 0 }}>Retry</button>
      </span>
    );
  }
  return null;
}

function ReviewPanel({
  verdict, setVerdict, missed, setMissed, gaps, setGaps, onSave, busy,
  saveStatus, onRetry, findingMarks, annotations,
  genre, isWorked, otherGenreModels, onSetWorked, onClearWorked
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const agrees = (findingMarks || []).filter((m) => m.mark === 'agree').length;
  const disagrees = (findingMarks || []).filter((m) => m.mark === 'wrong').length;
  const marked = agrees + disagrees;
  const circles = (annotations || []).length;
  const matchLocked = disagrees > 0 || circles > 0;
  const doneReady = !!verdict;
  const genreLabel = genre || 'this genre';

  useEffect(() => {
    if (matchLocked && verdict === 'match') setVerdict(null);
  }, [matchLocked, verdict, setVerdict]);

  useEffect(() => {
    if (!verdict) setConfirmOpen(false);
  }, [verdict]);

  const statusEl = saveStatusLabel(saveStatus, onRetry);
  const prompt = !verdict
    ? (matchLocked ? 'Pick Partial or Miss to finish this review' : 'Pick a verdict…')
    : 'Verdict saved. Click Done · next › when you have finished.';

  function vStyle(key, color, fill) {
    const on = verdict === key;
    const locked = key === 'match' && matchLocked;
    return {
      fontFamily: FONT,
      fontSize: 18,
      fontWeight: 700,
      minWidth: 150,
      minHeight: 56,
      padding: '10px 18px',
      borderRadius: 10,
      cursor: locked ? 'not-allowed' : 'pointer',
      background: on ? fill : '#0b0f14',
      border: `2px solid ${color}`,
      color,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: 2,
      textAlign: 'left',
      opacity: locked ? 0.35 : 1
    };
  }

  return (
    <div style={{ ...CARD, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 style={{ ...H2, marginBottom: 0 }}>Your review</h2>
      <p data-testid="review-summary" style={{ margin: 0, fontSize: 14, color: '#cbd5e1', fontFamily: FONT }}>
        So far:{' '}
        <b style={{ color: '#f9fafb' }}>{marked} point{marked === 1 ? '' : 's'} marked</b>
        {marked ? ` (${agrees} agree, ${disagrees} disagree)` : ''}
        {' · '}
        <b style={{ color: '#f9fafb' }}>{circles} circle{circles === 1 ? '' : 's'}</b> added
        {statusEl ? <>{' · '}<span data-testid="review-save-status">{statusEl}</span></> : null}
      </p>
      <div style={{ fontSize: 16, fontWeight: 700, color: '#f9fafb', fontFamily: FONT }}>
        <span style={{ color: '#E57200' }}>Step 1:</span> Your verdict on this critique
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          data-testid="verdict-match"
          disabled={matchLocked}
          onClick={() => !matchLocked && setVerdict('match')}
          style={vStyle('match', '#22c55e', '#064e3b')}
          title={matchLocked ? ADMIN_TIPS.matchLocked : ADMIN_TIPS.match}
        >
          ✓ Match
          <small style={{ fontSize: 12, fontWeight: 400, color: '#9ca3af' }}>
            {matchLocked ? 'Not available: you disagreed or circled something' : '\u00a0'}
          </small>
        </button>
        <button
          type="button"
          data-testid="verdict-partial"
          onClick={() => setVerdict('partial')}
          style={vStyle('partial', '#facc15', '#3a2f05')}
          title={ADMIN_TIPS.partial}
        >
          ! Partial
          <small style={{ fontSize: 12, fontWeight: 400, color: '#9ca3af' }}>Got the main point, missed some</small>
        </button>
        <button
          type="button"
          data-testid="verdict-miss"
          onClick={() => setVerdict('miss')}
          style={vStyle('miss', '#f87171', '#450a0a')}
          title={ADMIN_TIPS.miss}
        >
          ✗ Miss
          <small style={{ fontSize: 12, fontWeight: 400, color: '#9ca3af' }}>Main diagnosis wrong</small>
        </button>
      </div>
      <p data-testid="verdict-prompt" style={{ margin: 0, fontSize: 14, color: '#facc15', fontFamily: FONT }}>{prompt}</p>
      <label style={{ fontSize: 14, color: 'var(--ar-text-muted)' }} title={ADMIN_TIPS.missedNotes}>Anything else it missed or got wrong (optional, one point per line)</label>
      <textarea
        value={missed}
        onChange={(e) => setMissed(e.target.value)}
        title={ADMIN_TIPS.missedNotes}
        style={{ width: '100%', minHeight: 70, background: '#0b0f14', border: '1px solid var(--ar-border)', borderRadius: 8, color: '#fff', fontFamily: FONT, fontSize: 15, padding: 8, boxSizing: 'border-box' }}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {GAP_TAGS.map((t) => {
          const on = gaps.includes(t);
          return (
            <button
              key={t}
              type="button"
              title={GAP_TAG_TIPS[t] || t}
              onClick={() => setGaps((g) => (on ? g.filter((x) => x !== t) : [...g, t]))}
              style={{ border: `1px solid ${on ? '#E57200' : 'var(--ar-border)'}`, color: on ? '#E57200' : 'var(--ar-text)', background: 'transparent', borderRadius: 999, padding: '3px 10px', fontSize: 12, cursor: 'pointer', fontFamily: FONT }}
            >{t}</button>
          );
        })}
      </div>
      <div style={{ fontSize: 16, fontWeight: 700, color: '#f9fafb', fontFamily: FONT }}>
        <span style={{ color: '#E57200' }}>Step 2:</span> Finish
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          data-testid="done-next"
          disabled={busy || !doneReady}
          title={ADMIN_TIPS.doneNext}
          onClick={() => onSave({ next: true })}
          style={{
            fontFamily: FONT, fontSize: 15, fontWeight: 700, borderRadius: 10, padding: '12px 20px', minHeight: 48, border: 0,
            background: doneReady ? '#E57200' : '#374151',
            color: doneReady ? '#0b0f14' : '#6b7280',
            cursor: doneReady && !busy ? 'pointer' : 'not-allowed'
          }}
        >
          Done · next ›
        </button>
        {statusEl ? <span data-testid="review-save-status-2" style={{ fontSize: 13 }}>{statusEl}</span> : null}
      </div>
      {isWorked ? (
        <div data-testid="model-answer-on" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontFamily: FONT, fontSize: 14 }}>
          <span style={{ color: '#22c55e', fontWeight: 700 }}>✓ Model answer for {genreLabel}</span>
          <button
            type="button"
            data-testid="model-answer-switch-off"
            disabled={busy}
            title={ADMIN_TIPS.modelSwitchOff}
            onClick={() => onClearWorked?.()}
            style={OUTLINE}
          >
            Switch off
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            data-testid="model-answer-open"
            disabled={busy || !verdict}
            title={verdict ? ADMIN_TIPS.modelSet : ADMIN_TIPS.modelDisabled}
            onClick={() => verdict && setConfirmOpen(true)}
            style={{
              ...OUTLINE,
              opacity: verdict ? 1 : 0.45,
              cursor: verdict && !busy ? 'pointer' : 'not-allowed',
              alignSelf: 'flex-start'
            }}
          >
            Use as model answer for future {genreLabel} critiques
          </button>
          {confirmOpen ? (
            <div
              data-testid="model-answer-confirm"
              style={{
                border: '1px solid var(--ar-border)', borderRadius: 10, padding: 12,
                background: '#0b0f14', display: 'flex', flexDirection: 'column', gap: 10
              }}
            >
              <p style={{ margin: 0, fontSize: 14, color: '#e5e7eb', fontFamily: FONT, lineHeight: 1.45 }}>
                This critique, your tags and your circle labels will be fed into every future {genreLabel} critique as a model answer, until you switch it off. {otherGenreModels} other {genreLabel} model answer{otherGenreModels === 1 ? '' : 's'} {otherGenreModels === 1 ? 'is' : 'are'} currently in use.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  data-testid="model-answer-confirm-yes"
                  disabled={busy}
                  onClick={async () => {
                    await onSetWorked?.();
                    setConfirmOpen(false);
                  }}
                  style={{
                    fontFamily: FONT, fontSize: 14, fontWeight: 700, borderRadius: 8, padding: '8px 14px',
                    border: 0, background: '#E57200', color: '#0b0f14', cursor: busy ? 'not-allowed' : 'pointer'
                  }}
                >
                  Use as model answer
                </button>
                <button
                  type="button"
                  data-testid="model-answer-confirm-cancel"
                  disabled={busy}
                  onClick={() => setConfirmOpen(false)}
                  style={OUTLINE}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

const REEDIT_STATUS = { fixed: 'fixed', largely_fixed: 'largely fixed', partly: 'partly', not_yet: 'not yet' };

function dayLabel(d) {
  return formatCritiqueWhen(d);
}

function CompareImg({ src, cap }) {
  return (
    <div>
      {src
        ? <img src={src} alt={cap} style={{ width: '100%', aspectRatio: '3/2', objectFit: 'contain', background: '#000', borderRadius: 8, display: 'block' }} />
        : <div style={{ aspectRatio: '3/2', background: '#1f2937', borderRadius: 8 }} />}
      <p style={{ fontSize: 12, fontWeight: 700, color: String(cap || '').startsWith('ORIGINAL') ? '#E57200' : 'var(--ar-text-muted)', margin: '6px 0 0' }}>{cap}</p>
    </div>
  );
}

function ReeditCompareCard({ original, parent, photo, afterDate, c }) {
  const cmp = c && c.comparison;
  const before = original || parent;
  if (!before && !cmp) return null;
  const status = cmp ? (REEDIT_STATUS[cmp.parent_issue_status] || cmp.parent_issue_status) : '';
  const quoted = before?.main_issue || cmp?.parent_issue_summary;
  const lastWhen = formatCritiqueWhen(parent?.created_at);
  return (
    <div style={{ ...CARD, marginTop: 16 }}>
      <h2 style={H2}>Re-edit — before / after</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <CompareImg src={before?.image} cap={`ORIGINAL · ${dayLabel(before?.created_at)}`} />
        <CompareImg src={photo} cap={`LATEST RE-EDIT · ${dayLabel(afterDate)}`} />
      </div>
      {cmp ? (
        <>
          <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--ar-text-muted)' }}>
            <b>Since your original.</b>{' '}
            {/^no main issue$/i.test(String(quoted || ''))
              ? <>No main issue on the original — <b style={{ color: '#E57200' }}>{status}</b></>
              : <>Original main issue: <i>{quoted}</i> — <b style={{ color: '#E57200' }}>{status}</b></>}
          </p>
          <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ar-text-muted)' }}>
            <b>Since your last version{lastWhen ? ` (${lastWhen})` : ''}.</b>{' '}
            {cmp.since_last || '—'}
          </p>
        </>
      ) : (
        <p style={{ margin: '10px 0 0', fontSize: 13, color: '#fbbf24' }}>
          Comparison step did not run or was skipped — member still saw their critique. Check consistency flags.
        </p>
      )}
      {before ? <p style={{ margin: '10px 0 0', fontSize: 13 }}><Link href={`/academy/admin/critiques/${before.id}`}>Open original →</Link></p> : null}
    </div>
  );
}

function RerunCard({ replaces, replacedBy }) {
  if (!replaces && !replacedBy) return null;
  return (
    <div style={{ ...CARD, marginTop: 16 }}>
      <h2 style={H2}>Test re-run</h2>
      {replaces ? <p style={{ margin: 0, fontSize: 13 }}>Replaces <Link href={`/academy/admin/critiques/${replaces.id}`}>{replaces.title || replaces.id}</Link></p> : null}
      {replacedBy ? <p style={{ margin: replaces ? '8px 0 0' : 0, fontSize: 13 }}>Replaced by <Link href={`/academy/admin/critiques/${replacedBy.id}`}>{replacedBy.title || replacedBy.id}</Link></p> : null}
    </div>
  );
}

function usefulnessLabel(v) {
  if (v === 'very') return 'Very useful';
  if (v === 'quite') return 'Quite useful';
  if (v === 'not_very') return 'Not very useful';
  return 'No overall rating';
}

function MemberPointFeedbackBox({ row, critique, oldFeedback, oldNote, oldMeta }) {
  const points = useMemo(() => feedbackPoints(critique), [critique]);
  const byKey = Object.fromEntries((row?.point_marks || []).map((m) => [m.key, m]));
  if (!row && !oldFeedback) {
    return (
      <div style={CARD} data-testid="mf-admin-empty">
        <h2 style={H2}>Member feedback</h2>
        <p style={{ color: 'var(--ar-text-muted)', margin: 0 }}>No answer yet</p>
      </div>
    );
  }
  const sent = row?.submitted_at
    ? new Date(row.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : '';
  return (
    <div style={{ ...CARD, fontSize: 13.5, lineHeight: 1.55 }} data-testid="mf-admin-box">
      <div style={{ marginBottom: 8 }}>
        <span style={{
          display: 'inline-block', font: '700 11px Arial', padding: '2px 8px', borderRadius: 10,
          background: '#1e3a8a', color: '#93c5fd', marginRight: 6
        }}>MEMBER FEEDBACK</span>
        {row ? <b>{usefulnessLabel(row.usefulness)}</b> : null}
        {sent ? ` · sent ${sent}` : null}
      </div>
      {points.map((p) => {
        const mark = byKey[p.key];
        const colour = mark?.mark === 'agree' ? '#22c55e' : mark?.mark === 'not_right' ? '#f59e0b' : '#9ca3af';
        const word = mark?.mark === 'agree' ? 'agree' : mark?.mark === 'not_right' ? 'not right' : 'no answer';
        return (
          <div key={p.key} data-testid={`mf-admin-point-${p.key}`}>
            {p.id} {p.label}:{' '}
            <b style={{ color: colour }}>{word}</b>
            {mark?.comment ? `: "${mark.comment}"` : null}
          </div>
        );
      })}
      {(row?.circles || []).map((c) => (
        <div key={c.n} data-testid={`mf-admin-circ-${c.n}`}>
          {c.n} Member circle (shown on the photo in blue): {c.label ? `"${c.label}"` : '(no label)'}
        </div>
      ))}
      {row?.note ? (
        <div style={{ marginTop: 6, color: 'var(--ar-text-muted)' }}>Overall note: &ldquo;{row.note}&rdquo;</div>
      ) : null}
      {oldFeedback ? (
        <p style={{ margin: '10px 0 0' }}>
          <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: `1px solid ${oldMeta.border}`, color: oldMeta.color }}>{oldMeta.label}</span>
          {oldNote ? <span style={{ marginLeft: 8 }}>💬 {oldNote}</span> : null}
        </p>
      ) : null}
    </div>
  );
}

function costWithRetries(pence, retries) {
  const base = gbp(pence);
  if (!retries) return base;
  return `${base} (${retries} ${retries === 1 ? 'retry' : 'retries'})`;
}

export default function AdminCritiqueDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [verdict, setVerdict] = useState(null);
  const [missed, setMissed] = useState('');
  const [gaps, setGaps] = useState([]);
  const [annotations, setAnnotations] = useState([]);
  const [findingMarks, setFindingMarks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState({ kind: 'idle' });
  const [hydrateDone, setHydrateDone] = useState(false);
  const [otherGenreModels, setOtherGenreModels] = useState(0);
  const [highlightId, setHighlightId] = useState(null);
  const [openMarkerId, setOpenMarkerId] = useState(null);
  const [openNonce, setOpenNonce] = useState(0);
  const batchFilter = router.query.batch ? String(router.query.batch) : '';
  const { toReview, refresh } = useReviewList(batchFilter);
  const reviewedThisSession = useRef(new Set());
  const [session, setSession] = useState(null);
  const iframeRef = useRef(null);
  const saveRef = useRef({});
  const saveTimer = useRef(null);
  const skipAutosave = useRef(true);

  useEffect(() => {
    setSession(getAdminSession());
  }, []);

  useEffect(() => {
    if (router.isReady && router.query.session) {
      setSession(getAdminSession());
      const { session: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    }
  }, [router.isReady]);

  async function load() {
    if (!id) return;
    skipAutosave.current = true;
    setHydrateDone(false);
    setError('');
    const res = await adminFetch(`/api/admin/critiques/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) return setError('Not an admin');
    if (!res.ok) return setError(data.error || 'Failed');
    setDetail(data);
    const draft = readAdminReviewDraft(id);
    setVerdict(draft?.verdict !== undefined ? draft.verdict : (data.review?.verdict || null));
    setMissed(draft?.missed != null ? draft.missed : (data.review?.missed_notes || ''));
    setGaps(draft?.gaps ? asArray(draft.gaps) : asArray(data.review?.gap_tags));
    setAnnotations(draft?.annotations ? normalizeAnnotations(draft.annotations) : normalizeAnnotations(data.review?.annotations));
    setFindingMarks(draft?.findingMarks ? asArray(draft.findingMarks) : asArray(data.review?.finding_marks));
    setSaveStatus({ kind: 'idle' });
    setHydrateDone(true);
    setTimeout(() => { skipAutosave.current = false; }, 50);
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);
  useEffect(() => {
    setHighlightId(null);
    setOpenMarkerId(null);
    setOpenNonce(0);
  }, [id]);

  function focusPhotoMarker(markerId) {
    setHighlightId(markerId);
    setOpenMarkerId(markerId);
    setOpenNonce((n) => n + 1);
  }

  function applyFindingMark(payload) {
    setFindingMarks((prev) => {
      const rest = prev.filter((m) => !(m.kind === payload.kind && m.index === payload.index));
      const cmt = payload.comment ?? payload.note ?? '';
      if (!payload.mark && !String(cmt).trim()) return rest;
      const existing = prev.find((m) => m.kind === payload.kind && m.index === payload.index);
      return [...rest, {
        kind: payload.kind,
        index: payload.index,
        text: payload.text || existing?.text || '',
        mark: payload.mark || null,
        note: cmt,
        correction: cmt,
        comment: cmt
      }];
    });
  }

  useEffect(() => {
    const genre = detail?.critique?.genre;
    if (!genre || !id) return undefined;
    let cancelled = false;
    adminFetch('/api/admin/critiques?view=queue')
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        if (cancelled) return;
        const n = asArray(data.items).filter((i) => i.is_worked_example && i.genre === genre && i.id !== id).length;
        setOtherGenreModels(n);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [detail?.critique?.genre, id, detail?.review?.is_worked_example]);

  useEffect(() => {
    saveRef.current = {
      id, verdict, missed, gaps, annotations, findingMarks,
      worked: !!detail?.review?.is_worked_example
    };
  }, [id, verdict, missed, gaps, annotations, findingMarks, detail?.review?.is_worked_example]);

  function pushMarksToIframe(marks) {
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'ar-critique-finding-marks', marks }, '*');
    } catch (_e) { /* ignore */ }
  }

  useEffect(() => { pushMarksToIframe(findingMarks); }, [findingMarks]);

  async function persistReview(extra = {}) {
    const snap = { ...saveRef.current, ...extra };
    if (!snap.id) return { ok: false, error: 'missing id' };
    setSaveStatus({ kind: 'saving' });
    const res = await adminFetch(`/api/admin/critiques/${snap.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        verdict: snap.verdict,
        missed_notes: snap.missed,
        gap_tags: snap.gaps,
        annotations: snap.annotations,
        finding_marks: snap.findingMarks,
        is_worked_example: snap.worked
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = data.error || `Save failed (${res.status})`;
      setSaveStatus({ kind: 'error', message });
      return { ok: false, error: message };
    }
    const at = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    setSaveStatus({ kind: 'saved', at });
    clearAdminReviewDraft(snap.id);
    return { ok: true, data };
  }

  function scheduleAutosave() {
    if (skipAutosave.current) return;
    setSaveStatus({ kind: 'saving' });
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      persistReview().catch((e) => setSaveStatus({ kind: 'error', message: e.message || String(e) }));
    }, 800);
  }

  useEffect(() => {
    if (!hydrateDone) return undefined;
    if (!skipAutosave.current) {
      writeAdminReviewDraft(id, { verdict, missed, gaps, annotations, findingMarks });
    }
    scheduleAutosave();
    return () => clearTimeout(saveTimer.current);
  }, [verdict, missed, gaps, annotations, findingMarks, hydrateDone, id]);

  useEffect(() => {
    function onMsg(ev) {
      const data = ev?.data;
      if (!data || data.type !== 'ar-critique-finding-mark') return;
      if (data.critiqueId && id && data.critiqueId !== id) return;
      const { kind, index, mark, note, text } = data;
      if (!kind || index == null || !mark) return;
      setFindingMarks((prev) => {
        const rest = prev.filter((m) => !(m.kind === kind && m.index === index));
        return [...rest, {
          kind, index, text: text || '', mark,
          note: note || '', correction: note || ''
        }];
      });
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [id]);

  async function onSave({ next = false } = {}) {
    if (next && !verdict) return;
    setBusy(true);
    clearTimeout(saveTimer.current);
    const result = await persistReview({
      worked: !!detail?.review?.is_worked_example
    });
    setBusy(false);
    if (!result.ok) return setError(result.error || 'Save failed');
    if (next) {
      const q = queueQuery(router.query);
      reviewedThisSession.current.add(id);
      const nxt = nextUnreviewedAfter(toReview, id, reviewedThisSession.current);
      if (nxt && nxt.id !== id) {
        return router.push({ pathname: `/academy/admin/critiques/${nxt.id}`, query: q });
      }
      return router.push({ pathname: '/academy/admin/critiques', query: { ...q, note: 'all_reviewed' } });
    }
    return load();
  }

  async function setWorkedExample(on) {
    setBusy(true);
    clearTimeout(saveTimer.current);
    const result = await persistReview({ worked: !!on });
    setBusy(false);
    if (!result.ok) return setError(result.error || 'Save failed');
    setDetail((d) => (d ? { ...d, review: { ...(d.review || {}), is_worked_example: !!on } } : d));
    return result;
  }

  const critique = detail?.critique || {};
  const c = critique.critique || {};
  const fb = useMemo(() => feedbackMeta(critique.member_feedback), [critique.member_feedback]);
  const photo = detail?.images?.display || detail?.images?.working || detail?.images?.thumb || null;
  const findingGroups = useMemo(() => buildFindingGroups(c), [c]);
  const markerIndex = useMemo(() => buildMarkers(c), [c]);
  const flags = asArray(critique.consistency_flags);
  const memberUrl = session
    ? `/tools/photo-critique/${id}?review=1&session=${encodeURIComponent(session)}`
    : `/tools/photo-critique/${id}?review=1`;

  if (error) {
    return (
      <div className="ar-admin-container">
        <AdminTabs />
        <LoadStatus noun="critique" error={error} onRetry={() => load().catch((e) => setError(e.message))} />
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="ar-admin-container">
        <AdminTabs />
        <LoadStatus noun="critique" />
      </div>
    );
  }

  const memberLabel = detail.member?.name || detail.member?.email || critique.member_id;
  const version = critique.critique_criteria_versions?.version_label || '—';
  const isReedit = !!critique.parent_critique_id;
  const isFailed = critique.status === 'failed' || critique.status === 'error';

  return (
    <div
      className="ar-admin-container ar-admin-critique-detail"
      style={{ fontFamily: FONT, fontSize: 15, maxWidth: 'none', margin: 0, padding: '22px 24px', boxSizing: 'border-box' }}
    >
      <AdminTabs />
      <TopBar id={id} toReview={toReview} session={session} query={router.query} skipIds={reviewedThisSession.current} />
      <h1 className="ar-admin-title" style={{ marginBottom: 2, fontSize: 24, fontWeight: 700, fontFamily: FONT }}>{c.title || 'Critique'}</h1>
      <p style={{ fontSize: 13, color: 'var(--ar-text-muted)', margin: '2px 0 14px', fontFamily: FONT }}>
        {ukDateTime(critique.created_at)}
        {' · '}{memberLabel}
        {detail.is_test ? ' · TEST' : ''}
        {' · '}{routeLabel(critique.route, critique.intention_source)}
        {' · '}{sourceTag(critique.intention_source)}
        {' · '}{critique.genre || '—'}
        {' · '}{critique.edited ? 'edited' : 'unedited'}
        {' · '}{costWithRetries(critique.cost_pence, detail.retries)}
        {' · criteria '}{version}
      </p>

      {isFailed ? (
        <div style={{ ...CARD, borderColor: '#7f1d1d', marginBottom: 14, color: '#fca5a5' }}>
          <h2 style={{ ...H2, color: '#f87171' }}>Run failed</h2>
          <p style={{ margin: 0 }}>{detail.error_summary || critique.last_error || 'Failed (no error stored)'}</p>
        </div>
      ) : null}

      <div className="ar-critique-sbs-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,55fr) minmax(360px,45fr)', gap: 18, alignItems: 'start' }}>
        <div style={{ border: '2px solid #374151', borderRadius: 12, overflow: 'hidden', background: '#0b0f14' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#161d2a', borderBottom: '1px solid #374151', fontSize: 13, color: '#cbd5e1' }}>
            <span>WHAT THE MEMBER SAW (live member page)</span>
            <span>scrolls independently</span>
          </div>
          {session ? (
          <iframe
            ref={iframeRef}
            title="Member critique view"
            src={memberUrl}
            onLoad={() => pushMarksToIframe(findingMarks)}
            style={{ width: '100%', height: 'max(900px, calc(100vh - 160px))', border: 0, display: 'block', background: '#0b0f14' }}
          />
          ) : (
          <p style={{ padding: 24, color: '#cbd5e1' }}>Loading member view…</p>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 12 }}>
          <MemberPointFeedbackBox
            row={detail.member_point_feedback}
            critique={c}
            oldFeedback={critique.member_feedback}
            oldNote={critique.member_feedback_note}
            oldMeta={fb}
          />

          <ReviewPanel
            verdict={verdict} setVerdict={setVerdict}
            missed={missed} setMissed={setMissed}
            gaps={gaps} setGaps={setGaps}
            onSave={onSave} busy={busy}
            saveStatus={saveStatus}
            onRetry={() => persistReview().catch((e) => setSaveStatus({ kind: 'error', message: e.message || String(e) }))}
            findingMarks={findingMarks}
            annotations={annotations}
            genre={critique.genre}
            isWorked={!!detail?.review?.is_worked_example}
            otherGenreModels={otherGenreModels}
            onSetWorked={() => setWorkedExample(true)}
            onClearWorked={() => setWorkedExample(false)}
          />

          <PhotoCard
            photo={photo}
            annotations={annotations}
            setAnnotations={setAnnotations}
            memberCircles={detail.member_point_feedback?.circles || []}
            critique={c}
            highlightId={highlightId}
            openMarkerId={openMarkerId}
            openNonce={openNonce}
            findingMarks={findingMarks}
            onFindingMark={applyFindingMark}
            onMarkerActivate={(m) => setHighlightId(m.id)}
            onMarkerOpenChange={(mid) => {
              setOpenMarkerId(mid);
              setHighlightId(mid);
            }}
          />

          <FindingsMarksCard
            groups={findingGroups}
            marks={findingMarks}
            setMarks={setFindingMarks}
            flags={flags}
            byKey={markerIndex.byKey}
            highlightId={highlightId}
            onSelectMarker={(markerId) => {
              focusPhotoMarker(markerId);
              document.querySelector('[data-testid="admin-photo-markers"]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            onWrongDiagnosis={() => setGaps((g) => (g.includes('Diagnosis wrong') ? g : [...g, 'Diagnosis wrong']))}
          />

          {asArray(detail.reedits).length ? (
            <div style={CARD}>
              <h2 style={H2}>Re-edits</h2>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {asArray(detail.reedits).map((r) => (
                  <li key={r.id}><Link href={`/academy/admin/critiques/${r.id}`}>{r.title || r.id}</Link> · {ukDateTime(r.created_at)}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      {isReedit ? <ReeditCompareCard original={detail.original} parent={detail.parent} photo={photo} afterDate={critique.created_at} c={c} /> : null}
      <RerunCard replaces={detail.replaces} replacedBy={!isReedit ? detail.replaced_by : null} />

      <style>{`
        @media(max-width:1100px){
          .ar-critique-sbs-grid{grid-template-columns:1fr !important}
          .ar-critique-sbs-grid > div:last-child{position:static !important}
        }
      `}</style>
    </div>
  );
}
