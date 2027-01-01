import Head from 'next/head';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import styles from '../../styles/PhotoCritique.module.css';
import { assertJpeg, prepareJpeg, putSigned } from '../../lib/photo-critique/prepare-client';
import {
  authHeaders,
  bindMemberToolSession,
  dropSessionFromRouter,
  isAdminReviewContext,
  ensureSession,
  clearCritiqueHandoffAttempted,
  reloginForCritique,
  reloginIfStale,
  getStoredSession,
  decodeSessionPayload,
  isDemoInviteSession
} from '../../lib/photo-critique/client-session';
import {
  pollCritique,
  shouldPollRunResponse
} from '../../lib/photo-critique/client-run-wait';
import siteUrls from '../../lib/site-urls';
import CritiquePacksPanel from '../../components/photo-critique/CritiquePacksPanel';
import DemoPackCounts from '../../components/photo-critique/DemoPackCounts';
import { BrandRow } from '../../components/BrandLogo';
import StepCard, { stepMode } from '../../components/photo-critique/StepCard';
import WhatYoullGet from '../../components/photo-critique/WhatYoullGet';
import CritiqueLoginEnded from '../../components/photo-critique/CritiqueLoginEnded';
import { formatCritiqueWhen } from '../../lib/photo-critique/critique-time';
const { DASHBOARD_URL, PATHS } = siteUrls;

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

const TYPICAL_SECONDS = 75;
const SLOW_AFTER_SECONDS = TYPICAL_SECONDS * 2;
const PENDING_KEY = 'ar_critique_pending';

function formatElapsed(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(n) {
  const bytes = Number(n) || 0;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusLabel(status) {
  if (status === 'awaiting_intention') return 'Waiting for your intention';
  if (status === 'complete') return 'Complete';
  if (status === 'failed') return 'Failed';
  if (status === 'uploading') return 'Uploaded – not started';
  if (['measuring', 'critiquing'].includes(status)) return 'Working';
  return status || 'Working';
}

function intentionSourceTag(src) {
  const m = String(src || '').match(/^suggested_([123])$/);
  if (m) return `Suggested by the critique · you chose option ${m[1]}`;
  return 'Your own words';
}

function critiqueWord(n) {
  return Number(n) === 1 ? 'critique' : 'critiques';
}

function packBannerFromQuery(query) {
  const pack = String(query?.pack || '');
  const n = Number(query?.n);
  const credits = Number.isFinite(n) && n > 0 ? n : null;
  if (pack === 'cancelled') return { kind: 'cancelled' };
  if (pack === 'ok') return { kind: 'ok', credits, pending: true };
  return null;
}

function reeditCreditLine(allowance) {
  if (!allowance) return 'Uses 1 critique.';
  if (allowance.unlimited) return 'Uses 1 critique (unlimited — admin).';
  const remaining = Math.max(0, allowance.remaining ?? allowance.left ?? 0);
  const total = allowance.allowance ?? 0;
  const period = allowance.period_label || 'this month';
  if (allowance.plan === 'annual' || allowance.plan === 'monthly') return `Uses 1 critique (${remaining} of ${total} left in ${period}).`;
  if (remaining > 0) return `Uses 1 critique (${remaining} left).`;
  return 'Uses 1 critique.';
}

function buildReeditState(row, chainEnd) {
  const end = chainEnd && chainEnd.id ? chainEnd : row;
  return {
    id: end.id,
    title: end.title || (row.critique && row.critique.title) || 'your photo',
    created_at: end.created_at || row.created_at,
    intention: end.intention || row.intention,
    intention_source: row.intention_source || null
  };
}

export default function PhotoCritiqueUploadPage() {
  const router = useRouter();
  const [intention, setIntention] = useState('');
  const [genre, setGenre] = useState('');
  const [edited, setEdited] = useState('no');
  const [file, setFile] = useState(null);
  const [fileDims, setFileDims] = useState(null);
  const [localPreview, setLocalPreview] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [critiqueId, setCritiqueId] = useState(null);
  const [thumbUrl, setThumbUrl] = useState('');
  const [error, setError] = useState('');
  const [choiceError, setChoiceError] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [pct, setPct] = useState(0);
  const [eta, setEta] = useState('');
  const [alive, setAlive] = useState(true);
  const [allowance, setAllowance] = useState(null);
  const [critiquedTotal, setCritiquedTotal] = useState(0);
  const [items, setItems] = useState([]);
  const [listReady, setListReady] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [hidingId, setHidingId] = useState(null);
  const [choices, setChoices] = useState(null);
  const fileInputRef = useRef(null);
  const [pendingId, setPendingId] = useState(null);
  const [retryId, setRetryId] = useState(null);
  const [ownIntention, setOwnIntention] = useState('');
  const [selectedChoice, setSelectedChoice] = useState(null);
  const [intentionSource, setIntentionSource] = useState(null);
  const [loggedIn, setLoggedIn] = useState(null);
  const [demo, setDemo] = useState(null);
  const [reedit, setReedit] = useState(null);
  const [genreDone, setGenreDone] = useState(false);
  const [intentionDone, setIntentionDone] = useState(false);
  const [intentionSkipped, setIntentionSkipped] = useState(false);
  const [editingStep, setEditingStep] = useState(null);
  const [packBanner, setPackBanner] = useState(null);
  const lastProgress = useRef(Date.now());
  const thumbObj = useRef(null);
  const currentStepRef = useRef(null);

  const countLabels = useMemo(() => {
    if (!allowance) {
      return { critiqued: '—', remaining: '—', month: '—' };
    }
    if (allowance.unlimited) {
      return {
        critiqued: String(critiquedTotal || 0),
        remaining: '∞',
        month: '∞'
      };
    }
    const remainingRaw = Math.max(0, Number(allowance.left ?? allowance.remaining) || 0);
    const hideZero = !!(packBanner && packBanner.kind === 'ok' && packBanner.pending && remainingRaw === 0);
    const remaining = hideZero ? '…' : remainingRaw;
    const monthlyLeft = Math.max(0, Number(allowance.monthly_left ?? allowance.remaining) || 0);
    const total = Math.max(0, Number(allowance.allowance) || 0);
    return {
      critiqued: String(critiquedTotal || 0),
      remaining: String(remaining),
      month: total ? `${monthlyLeft} of ${total} left` : String(monthlyLeft)
    };
  }, [allowance, critiquedTotal, packBanner]);

  const hideDemoSales = useMemo(() => {
    if (demo || isDemoInviteSession() || String(router.query.demo || '') === '1') return true;
    if (!loggedIn) return false;
    const sub = decodeSessionPayload(getStoredSession('critique'))?.sub;
    return String(sub || '').startsWith('demo_');
  }, [demo, loggedIn, router.query.demo]);

  const upgradeHref = useMemo(() => {
    if (hideDemoSales) return null;
    if (!allowance || allowance.unlimited) return null;
    const trialUsed = allowance.plan === 'trial' && (allowance.remaining ?? 0) <= 0;
    const noPlan = allowance.plan === 'none' && (allowance.left || 0) <= 0;
    if (trialUsed || noPlan) return allowance.upgrade_url || DASHBOARD_URL;
    return null;
  }, [allowance, hideDemoSales]);

  const upgradeNote = useMemo(() => {
    if (hideDemoSales) return '';
    if (!allowance || allowance.unlimited) return '';
    if (allowance.plan === 'trial' && (allowance.remaining ?? 0) <= 0) {
      const ann = allowance.annual_allowance;
      if (Number.isFinite(Number(ann))) {
        return `Your trial critique is used — join the annual membership for ${ann} ${critiqueWord(ann)} a month.`;
      }
      return 'Your trial critique is used — join the annual membership for monthly critiques.';
    }
    if (allowance.plan === 'annual' && (allowance.left || 0) <= 0) return '';
    if (allowance.plan === 'none' && !allowance.purchased_paused) {
      return 'Buy a critique pack — no membership needed. Pack critiques last 12 months; any free monthly or trial critiques are used first.';
    }
    return '';
  }, [allowance, hideDemoSales]);

  function critiqueResultPath(id) {
    const session = getStoredSession('critique');
    if (!session) return `/tools/photo-critique/${id}`;
    const q = new URLSearchParams({ session });
    return `/tools/photo-critique/${id}?${q.toString()}`;
  }

  const critiqueIdRef = useRef(null);
  const [uploadReady, setUploadReady] = useState(false);
  const [resumeName, setResumeName] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const runStarted = useRef(null);

  function resumeOpts() {
    return {
      resumeId: critiqueIdRef.current || critiqueId || router.query.resume || null,
      parentId: reedit?.id || router.query.parent || null
    };
  }

  async function headersOrRelogin() {
    if (reloginIfStale(resumeOpts())) return null;
    const headers = await authHeaders();
    if (headers.Authorization) return headers;
    setLoggedIn(false);
    return null;
  }

  useEffect(() => { critiqueIdRef.current = critiqueId; }, [critiqueId]);

  useEffect(() => {
    if (!router.isReady) return;
    const next = packBannerFromQuery(router.query);
    if (next) setPackBanner(next);
  }, [router.isReady, router.query.pack, router.query.n]);

  useEffect(() => {
    if (!packBanner || packBanner.kind !== 'ok' || packBanner.pending !== true) return undefined;
    if (loggedIn && allowance != null) {
      const left = Number(allowance.left ?? allowance.remaining) || 0;
      if (left > 0 || !packBanner.credits) {
        setPackBanner((b) => (b && b.pending ? { ...b, pending: false } : b));
        return undefined;
      }
    }
    let ticks = 0;
    const t = setInterval(() => {
      ticks += 1;
      if (loggedIn) refreshList();
      if (ticks >= 8) {
        setPackBanner((b) => (b && b.pending ? { ...b, pending: false } : b));
        clearInterval(t);
      }
    }, 1500);
    return () => clearInterval(t);
  }, [packBanner, loggedIn, allowance]);

  const hasCredits = !allowance || allowance.unlimited || (allowance.left != null && allowance.left > 0);
  const packLeft = Math.max(0, Number(allowance?.purchased_left) || 0);
  const showDemoCounters = hideDemoSales && !!demo;
  const demoBlocked = !!(demo && packLeft <= 0 && demo.status !== 'Converted' && (
    demo.status === 'Used up' || demo.status === 'Expired' || demo.status === 'Revoked' || demo.photos_left <= 0
  ));
  const demoBlockedNoCredits = false;
  const canOfferPacks = !!(
    loggedIn
    && allowance
    && !allowance.unlimited
    && (allowance.can_buy_packs || allowance.purchased_paused)
  );
  const showPackPanel = !!(canOfferPacks && (allowance.left ?? 0) <= 0);
  const packDeepLink = router.isReady
    && (String(router.query.buy || '') === '1' || String(router.query.packs || '') === '1')
    && allowance?.can_buy_packs;
  const showBuyPacksOnly = packDeepLink;
  const blockUploadFlow = showPackPanel && !showBuyPacksOnly;
  const uploaded = !!critiqueId && uploadReady;
  const awaitingIntention = Array.isArray(choices) && choices.length > 0 && !!pendingId;
  const intentionPicked = !!(selectedChoice || ownIntention.trim());
  const canUpload = !!file && !busy && !uploaded && hasCredits;
  const intentionReady = awaitingIntention ? intentionPicked : true;
  const canStart = uploaded && !busy && hasCredits && intentionReady;
  const previewSrc = localPreview || thumbUrl;
  const suggesting = busy && uploaded && !awaitingIntention && !reedit && !intention.trim();
  const stepDone = {
    1: !!(file || resumeName),
    2: uploaded,
    3: !!(reedit || genreDone),
    4: !!(reedit || intentionDone || (awaitingIntention && intentionPicked)),
    5: false
  };
  const currentStep = (() => {
    if (awaitingIntention && !intentionPicked) return 4;
    if (editingStep) return editingStep;
    if (awaitingIntention && intentionPicked) return 5;
    if (busy && uploaded) return 5;
    if (!stepDone[1]) return 1;
    if (!stepDone[2]) return 2;
    if (!stepDone[3]) return 3;
    if (!stepDone[4]) return 4;
    return 5;
  })();

  useEffect(() => {
    const el = currentStepRef.current;
    if (!el || loggedIn !== true || blockUploadFlow) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mobile = window.matchMedia('(max-width: 600px)').matches;
    const offset = 24 + (mobile ? 64 : 0);
    const top = el.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
    const focusable = el.querySelector('input:not([type="hidden"]), select, textarea, button:not([disabled]), [tabindex="0"]');
    if (focusable) focusable.focus({ preventScroll: true });
  }, [currentStep, loggedIn, blockUploadFlow, uploaded, file]);

  async function refreshList(page = historyPage) {
    try {
      const headers = await authHeaders();
      if (!headers.Authorization) {
        if (reloginForCritique(resumeOpts())) return;
        setLoggedIn(false);
        return;
      }
      const res = await fetch(`/api/photo-critique/list?page=${Math.max(1, page)}`, {
        headers,
        signal: AbortSignal.timeout(25000)
      });
      if (res.status === 401) {
        if (reloginForCritique(resumeOpts())) return;
        setLoggedIn(false);
        return;
      }
      if (!res.ok) {
        setLoggedIn(true);
        return;
      }
      setLoggedIn(true);
      const data = await res.json();
      setAllowance(data.allowance);
      setCritiquedTotal(Number(data.critiqued_total) || 0);
      setItems(data.items || []);
      const nextPage = Math.max(1, Number(data.page) || 1);
      const pages = Math.max(1, Number(data.total_pages) || 1);
      setHistoryPage(Math.min(nextPage, pages));
      setHistoryTotalPages(pages);
      setHistoryTotal(Number(data.total_visible) || 0);
      try {
        const demoRes = await fetch('/api/photo-critique/demo-me', {
          headers,
          signal: AbortSignal.timeout(8000)
        });
        const demoJson = await demoRes.json().catch(() => ({}));
        setDemo(demoJson.demo ? demoJson : null);
      } catch (_e) {
        setDemo(null);
      }
      if (nextPage > pages && page !== pages) {
        return refreshList(pages);
      }
    } catch (_e) {
      setLoggedIn(true);
    } finally {
      setListReady(true);
    }
  }

  async function hideCritique(id) {
    if (!id || hidingId) return;
    if (!window.confirm('Remove this critique from your list? This does not refund credits or change your counts.')) {
      return;
    }
    setHidingId(id);
    try {
      const headers = await headersOrRelogin();
      if (!headers) return;
      const res = await fetch(`/api/photo-critique/${id}`, { method: 'DELETE', headers });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not remove critique');
      }
      await refreshList(historyPage);
    } catch (err) {
      setError(err.message || 'Could not remove critique');
    } finally {
      setHidingId(null);
    }
  }

  useEffect(() => {
    if (getStoredSession('critique')) {
      setLoggedIn(true);
      refreshList();
    }
    const bootTimer = setTimeout(() => {
      setLoggedIn((v) => (v == null ? false : v));
    }, 8000);
    return () => clearTimeout(bootTimer);
  }, []);

  useEffect(() => {
    if (!router.isReady) return undefined;
    const packRet = String(router.query.pack || '');
    const bound = bindMemberToolSession(router.query) || getStoredSession('critique');
    if (!bound) {
      if (isAdminReviewContext() || packRet === 'ok' || packRet === 'cancelled') {
        dropSessionFromRouter(router);
        setLoggedIn(false);
        setListReady(true);
        return undefined;
      }
      if (reloginForCritique(resumeOpts())) return undefined;
      dropSessionFromRouter(router);
      setLoggedIn(false);
      setListReady(true);
      return undefined;
    }
    setLoggedIn(true);
    ensureSession()
      .then(async (token) => {
        const sessionTok = token || bound;
        dropSessionFromRouter(router);
        if (!sessionTok) {
          const headers = await authHeaders();
          if (!headers.Authorization) {
            if (reloginForCritique(resumeOpts())) return;
            setLoggedIn(false);
            setListReady(true);
            return;
          }
        }
        clearCritiqueHandoffAttempted();
        try {
          const raw = window.sessionStorage.getItem(PENDING_KEY);
          if (raw) {
            const saved = JSON.parse(raw);
            if (saved?.id && Array.isArray(saved.choices) && saved.choices.length === 3) {
              setPendingId(saved.id);
              setCritiqueId(saved.id);
              critiqueIdRef.current = saved.id;
              setUploadReady(true);
              setChoices(saved.choices);
            }
          }
        } catch (_e) { /* ignore */ }
        return refreshList();
      })
      .catch(() => {
        if (reloginForCritique(resumeOpts())) return;
        setLoggedIn(false);
        setListReady(true);
      });
    return undefined;
  }, [router.isReady]);

  useEffect(() => {
    function onVis() {
      if (document.visibilityState !== 'visible') return;
      reloginIfStale(resumeOpts());
    }
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  });

  useEffect(() => () => {
    if (thumbObj.current) URL.revokeObjectURL(thumbObj.current);
  }, []);

  // Re-edit mode: ?parent=<id>. Only engages when the parent belongs to the signed-in
  // member (the API 403s otherwise) and is a completed critique with an intention.
  useEffect(() => {
    if (!router.isReady) return undefined;
    const pid = router.query.parent;
    if (!pid) { setReedit(null); return undefined; }
    let cancelled = false;
    (async () => {
      try {
        const headers = await authHeaders();
        if (!headers.Authorization) return;
        const res = await fetch(`/api/photo-critique/${pid}`, { headers });
        if (!res.ok) return; // not owned / not found → ignore, run a normal upload
        const data = await res.json();
        const row = data.critique;
        if (cancelled || !row || row.status !== 'complete' || !row.intention) return;
        const next = buildReeditState(row, data.chain_end);
        setReedit(next);
        setIntention(next.intention);
        setEdited('yes');
      } catch (_e) { /* ignore → normal upload */ }
    })();
    return () => { cancelled = true; };
  }, [router.isReady, router.query.parent]);

  useEffect(() => {
    if (!router.isReady || loggedIn !== true) return undefined;
    const rid = router.query.resume;
    if (!rid || Array.isArray(rid)) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const headers = await authHeaders();
        if (!headers.Authorization) return;
        const res = await fetch(`/api/photo-critique/${rid}`, { headers });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const row = data.critique;
        if (!row || !['uploading', 'failed', 'awaiting_intention'].includes(row.status)) return;
        setCritiqueId(row.id);
        critiqueIdRef.current = row.id;
        setUploadReady(true);
        if (row.genre) setGenre(row.genre);
        setEdited(row.edited ? 'yes' : 'no');
        if (row.intention) setIntention(row.intention);
        setThumbUrl(data.images?.thumb || data.images?.display || '');
        setResumeName(row.upload_filename || '');
        if (row.source_width && row.source_height) {
          setFileDims({ w: row.source_width, h: row.source_height });
        }
        if (row.status === 'failed') setRetryId(row.id);
        if (row.status === 'awaiting_intention') {
          const next = row.suggested_intentions
            || data.critique?.suggested_intentions
            || [];
          if (Array.isArray(next) && next.length) savePending(row.id, next);
        }
      } catch (_e) { /* keep empty form */ }
    })();
    return () => { cancelled = true; };
  }, [router.isReady, loggedIn, router.query.resume]);

  function bumpProgress(nextStep, nextPct) {
    setStep(nextStep);
    setPct((prev) => {
      const capped = nextStep === 'done' ? nextPct : Math.min(95, nextPct);
      return Math.max(prev, capped);
    });
    lastProgress.current = Date.now();
    setAlive(true);
  }

  function savePending(id, nextChoices) {
    setPendingId(id);
    setChoices(nextChoices);
    setSelectedChoice(null);
    setOwnIntention('');
    setIntentionSource(null);
    try {
      window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ id, choices: nextChoices }));
    } catch (_e) { /* ignore */ }
  }

  function clearPending() {
    setPendingId(null);
    setChoices(null);
    setSelectedChoice(null);
    setOwnIntention('');
    setIntentionSource(null);
    try { window.sessionStorage.removeItem(PENDING_KEY); } catch (_e) { /* ignore */ }
  }

  function wipeChosenPhoto() {
    setCritiqueId(null);
    critiqueIdRef.current = null;
    setUploadReady(false);
    setRetryId(null);
    setGenreDone(false);
    setIntentionDone(false);
    setIntentionSkipped(false);
    setEditingStep(null);
    clearPending();
    setStep('');
    setPct(0);
    if (thumbObj.current) URL.revokeObjectURL(thumbObj.current);
    thumbObj.current = null;
    setThumbUrl('');
  }

  function acceptFile(f) {
    if (!f) return;
    setError('');
    setChoiceError('');
    try {
      assertJpeg(f);
      wipeChosenPhoto();
      setFile(f);
      setFileDims(null);
      if (localPreview) URL.revokeObjectURL(localPreview);
      const preview = URL.createObjectURL(f);
      setLocalPreview(preview);
      const img = new Image();
      img.onload = () => setFileDims({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => setFileDims(null);
      img.src = preview;
    } catch (err) {
      setFile(null);
      setFileDims(null);
      setError(err.message);
    }
  }

  function onFile(e) {
    acceptFile(e.target.files?.[0]);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragOver(false);
    if (busy) return;
    acceptFile(e.dataTransfer?.files?.[0]);
  }

  function startEtaTick() {
    const started = Date.now();
    runStarted.current = started;
    lastProgress.current = Date.now();
    setElapsedSec(0);
    setEta('');
    return setInterval(() => {
      const forced = typeof window !== 'undefined' ? window.__AR_PC_FORCE_ELAPSED : null;
      const elapsed = Number.isFinite(forced) ? Number(forced) : Math.round((Date.now() - started) / 1000);
      setElapsedSec(elapsed);
      setPct((prev) => {
        if (prev >= 95) return prev;
        if (elapsed >= TYPICAL_SECONDS) {
          return Math.min(95, Math.max(prev, 90 + Math.min(5, Math.floor((elapsed - TYPICAL_SECONDS) / 12))));
        }
        const target = Math.max(prev, 70 + Math.floor((elapsed / TYPICAL_SECONDS) * 20));
        return Math.min(90, target);
      });
      setAlive(true);
    }, 500);
  }

  function progressStatus() {
    const label = suggesting
      ? 'Reading your photo to suggest intentions…'
      : (STEP_LABELS[step] || step || 'Working');
    const thinking = busy && (suggesting || step === 'critiquing' || step === 'measuring' || step === 'preparing' || step === 'uploading');
    let status = '';
    if (thinking) {
      if (elapsedSec >= SLOW_AFTER_SECONDS) status = 'Taking longer than usual, still working.';
      else if (elapsedSec >= TYPICAL_SECONDS) status = 'almost there';
      else status = `Thinking… ${formatElapsed(elapsedSec)}`;
    } else if (eta) {
      status = eta;
    }
    const line = thinking
      ? `${label} · ${status}`
      : `${label}${pct ? ` · ${pct}%` : ''}${status ? ` · ${status}` : ''}`;
    return { label, thinking, line, barPct: Math.min(pct || 0, 95) };
  }

  function ProgressModal() {
    if (!(busy && uploaded)) return null;
    const { thinking, line, barPct } = progressStatus();
    const title = suggesting
      ? 'Suggesting intentions'
      : (reedit ? 'Writing your re-edit critique' : 'Writing your critique');
    return (
      <div className={styles.progressModal} role="dialog" aria-modal="true" aria-busy="true" aria-labelledby="pc-progress-title">
        <div className={styles.progressModalCard}>
          <p className={styles.progressModalEyebrow}><span className={styles.stepNum}>Step 5</span></p>
          <h2 id="pc-progress-title" className={styles.progressModalTitle}>{title}</h2>
          <p className={styles.progressModalHelp}>
            {suggesting
              ? 'Reading your photo to suggest three intentions. This usually takes about a minute.'
              : 'Stay on this page — the critique usually takes about a minute.'}
          </p>
          <div
            className={styles.progressModalBar}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(barPct)}
            aria-label="Critique progress"
          >
            <div className={styles.progressModalFill} style={{ width: `${barPct}%` }} />
            <span className={styles.progressModalPct}>{Math.round(barPct)}%</span>
          </div>
          <div className={styles.progressModalLine}>
            {thinking ? <span className={styles.pulseDot} aria-hidden="true" /> : null}
            {line}
          </div>
        </div>
      </div>
    );
  }

  function UploadStatusBox() {
    if (!file) return null;
    const preparing = busy && !uploaded && step !== 'failed';
    const done = uploaded;
    const failed = step === 'failed' && !uploaded;
    let msg = 'Ready to upload. Your original never leaves your device.';
    if (preparing && step === 'uploading') {
      msg = 'Uploading the working copy and detail crops securely. Your original never leaves your device.';
    } else if (preparing) {
      msg = 'Preparing on your computer: working copy 4000 px + nine 100% detail crops. Your original never leaves your device.';
    } else if (done) {
      msg = 'Uploaded. Large working files will be deleted when the critique finishes — we keep only small thumbs for your result.';
    } else if (failed) {
      msg = STEP_LABELS.failed;
    }
    const dims = fileDims ? `${fileDims.w} × ${fileDims.h}` : '';
    const detail = [formatBytes(file.size), dims].filter(Boolean).join(' · ');
    const preview = localPreview || thumbUrl;
    const showBar = preparing || failed || done;
    const barPct = done ? 100 : Math.min(pct || 0, 95);
    return (
      <div className={styles.statusBox} aria-live="polite">
        <div className={styles.statusRow}>
          {preview ? <img className={styles.statusThumb} src={preview} alt="" /> : <div className={styles.statusThumb} />}
          <div className={styles.statusMeta}>
            <div className={styles.statusName}>{file.name}</div>
            {detail ? <div className={styles.statusDetail}>{detail}</div> : null}
          </div>
          {showBar ? <div className={styles.statusPct}>{done ? '100%' : `${Math.round(barPct)}%`}</div> : null}
        </div>
        <div className={styles.statusMsg}>{msg}</div>
        {showBar ? (
          <div className={styles.bar}><div className={styles.fill} style={{ width: `${barPct}%` }} /></div>
        ) : null}
      </div>
    );
  }

  async function finishFromRow(id, tick, run) {
    bumpProgress('done', 100);
    if (run.status === 'awaiting_intention') {
      const next = run.suggested_intentions || run.critique?.suggested_intentions || [];
      savePending(id, next);
      setRetryId(null);
      setBusy(false);
      clearInterval(tick);
      await refreshList();
      return;
    }
    clearPending();
    setRetryId(null);
    router.push(critiqueResultPath(id));
  }

  async function runPipeline(id, headers, tick, meta) {
    bumpProgress('measuring', 70);
    bumpProgress('critiquing', 80);
    let runRes = null;
    let run = {};
    let fetchErr = null;
    try {
      runRes = await fetch('/api/photo-critique/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          critique_id: id,
          intention: meta?.intention,
          intention_source: meta?.intention_source,
          genre: meta?.genre,
          edited: meta?.edited
        })
      });
      run = await runRes.json().catch(() => ({}));
    } catch (e) {
      fetchErr = e;
    }
    if (runRes?.status === 401) {
      if (reloginForCritique(resumeOpts())) return;
      setLoggedIn(false);
      return;
    }
    if (runRes?.status === 400 && /already complete/i.test(String(run.error || ''))) {
      clearPending();
      setRetryId(null);
      router.push(critiqueResultPath(id));
      return;
    }
    if (shouldPollRunResponse(runRes?.status, run, fetchErr)) {
      const row = await pollCritique(id, headers);
      await finishFromRow(id, tick, row);
      return;
    }
    if (!runRes?.ok) {
      if (run.status === 'failed') setRetryId(id);
      throw new Error(run.error || 'Critique failed');
    }
    await finishFromRow(id, tick, run);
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
      if (prepared.width && prepared.height) {
        setFileDims({ w: prepared.width, h: prepared.height });
      }
      const headers = await headersOrRelogin();
      if (!headers) return;
      bumpProgress('uploading', 30);
      const upRes = await fetch('/api/photo-critique/upload-urls', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          edited: edited === 'yes',
          parent_critique_id: reedit?.id || null,
          source_width: prepared.width || null,
          source_height: prepared.height || null,
          crop_px: prepared.crop_px || null,
          small_file: !!prepared.small_file,
          upload_filename: file?.name || null
        })
      });
      const up = await upRes.json();
      if (upRes.status === 401) {
        if (reloginForCritique(resumeOpts())) return;
        setLoggedIn(false);
        return;
      }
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
      thumbObj.current = URL.createObjectURL(prepared.working);
      setThumbUrl(thumbObj.current);
      setCritiqueId(up.critique_id);
      critiqueIdRef.current = up.critique_id;
      setRetryId(null);
      bumpProgress('done', 100);
      setEta('');
      await refreshList();
      // Settle upload before enabling Start (avoids swallowed first click under dimmed/pointer-events).
      setBusy(false);
      setUploadReady(true);
    } catch (err) {
      setError(err.message || String(err));
      bumpProgress('failed', pct);
      setUploadReady(false);
    } finally {
      clearInterval(tick);
      setBusy(false);
    }
  }

  async function startCritique() {
    const id = critiqueIdRef.current || critiqueId;
    if (!id || !uploadReady) return;
    if (busy) return;
    if (awaitingIntention) {
      const own = ownIntention.trim();
      const text = own || selectedChoice;
      if (!text) return setChoiceError('Pick a suggestion or write your own intention.');
      const source = own ? 'own_written' : (intentionSource || 'own_written');
      await pickIntention(text, { intention_source: source });
      return;
    }
    setBusy(true);
    setError('');
    setChoiceError('');
    setPct(70);
    const tick = startEtaTick();
    try {
      const headers = await headersOrRelogin();
      if (!headers) { setBusy(false); return; }
      await runPipeline(id, headers, tick, {
        intention: reedit ? reedit.intention : (intention.trim() || null),
        intention_source: reedit ? reedit.intention_source : (intention.trim() ? 'own_upload' : null),
        genre: genre || null,
        edited: reedit ? true : edited === 'yes'
      });
    } catch (err) {
      if (err.failed) setRetryId(id);
      setError(err.message || String(err));
      bumpProgress('failed', pct);
      setBusy(false);
    } finally {
      clearInterval(tick);
    }
  }

  async function tryAgain() {
    if (!retryId) return;
    const retryText = ownIntention.trim() || intention.trim() || (choices && choices[0]) || '';
    if (awaitingIntention || (choices && choices.length)) {
      await pickIntention(retryText);
      return;
    }
    setBusy(true);
    setError('');
    setChoiceError('');
    const tick = startEtaTick();
    try {
      const headers = await headersOrRelogin();
      if (!headers) { setBusy(false); return; }
      const peek = await fetch(`/api/photo-critique/${retryId}`, { headers });
      const peekJson = await peek.json().catch(() => ({}));
      const row = peekJson.critique || peekJson;
      if (row.status === 'complete' || row.status === 'awaiting_intention') {
        await finishFromRow(retryId, tick, row);
        return;
      }
      if (row.status === 'measuring' || row.status === 'critiquing') {
        const done = await pollCritique(retryId, headers);
        await finishFromRow(retryId, tick, done);
        return;
      }
      if (row.status !== 'failed') {
        setBusy(false);
        return;
      }
      await runPipeline(retryId, headers, tick, {
        intention: reedit ? reedit.intention : (intention.trim() || null),
        intention_source: reedit ? reedit.intention_source : undefined,
        genre: genre || null,
        edited: reedit ? true : edited === 'yes'
      });
    } catch (err) {
      if (err.failed) setRetryId(retryId);
      setError(err.message || String(err));
      bumpProgress('failed', pct);
      setBusy(false);
    } finally {
      clearInterval(tick);
    }
  }

  async function pickIntention(text, opts = {}) {
    const id = pendingId || critiqueId;
    if (!id) {
      setChoiceError('No critique waiting for an intention — start again from Step 5.');
      return;
    }
    if (!text || !String(text).trim()) {
      setChoiceError('Pick a numbered suggestion or write your own intention.');
      return;
    }
    setSelectedChoice(String(text).trim());
    setBusy(true);
    setChoiceError('');
    setError('');
    bumpProgress('critiquing', 85);
    const tick = opts.tick || startEtaTick();
    try {
      const headers = opts.headers || await headersOrRelogin();
      if (!headers) { setBusy(false); return; }
      let res = null;
      let data = {};
      let fetchErr = null;
      try {
        res = await fetch('/api/photo-critique/choose-intention', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            critique_id: id,
            intention: String(text).trim(),
            intention_source: opts.intention_source || 'own_written'
          })
        });
        data = await res.json().catch(() => ({}));
      } catch (e) {
        fetchErr = e;
      }
      if (res?.status === 401) {
        if (reloginForCritique(resumeOpts())) return;
        setLoggedIn(false);
        return;
      }
      if (shouldPollRunResponse(res?.status, data, fetchErr)) {
        const row = await pollCritique(id, headers);
        await finishFromRow(id, tick, row);
        return;
      }
      if (!res?.ok) {
        if (data.status === 'failed') setRetryId(id);
        throw new Error(data.error || 'Could not finish critique');
      }
      bumpProgress('done', 100);
      clearPending();
      setRetryId(null);
      router.push(critiqueResultPath(id));
    } catch (err) {
      if (err.failed) setRetryId(id);
      setChoiceError(err.message || String(err));
      bumpProgress('failed', pct);
      setBusy(false);
    } finally {
      if (!opts.tick) clearInterval(tick);
    }
  }

  return (
    <>
      <Head><title>{hideDemoSales ? 'Photo Critique from Alan Ranger' : 'Photo Critique Online | Alan Ranger Academy'}</title></Head>
      <div className={styles.page}>
        <div className={styles.wrap}>
          <BrandRow size="upload" spaced>
            <h1 className={styles.title}><span className={styles.titleIcon} aria-hidden="true">👁</span> {hideDemoSales ? 'Photo Critique from Alan Ranger' : 'Photo Critique Online'}</h1>
          </BrandRow>
          {showDemoCounters && demo ? (
            <p className={styles.hint} style={{ marginTop: 0, marginBottom: 14 }}>
              Your private demo · {demo.photos_allowed} photos · until {demo.expires_label}
            </p>
          ) : null}
          {packBanner ? (
            <div
              className={`${styles.packReturnBanner}${packBanner.kind === 'cancelled' ? ` ${styles.packReturnBannerCancelled}` : ''}`}
              role="status"
              data-ar-pack-return={packBanner.kind}
            >
              <span>
                {packBanner.kind === 'cancelled'
                  ? 'Checkout cancelled — nothing was charged'
                  : packBanner.pending
                    ? 'Payment received — adding your critiques…'
                    : packBanner.credits
                      ? <><b>{packBanner.credits} {critiqueWord(packBanner.credits)} added</b> — thank you</>
                      : <><b>Critiques added</b> — thank you</>}
              </span>
              <button
                type="button"
                className={styles.packReturnDismiss}
                aria-label="Dismiss"
                onClick={() => {
                  setPackBanner(null);
                  const q = { ...router.query };
                  delete q.pack;
                  delete q.n;
                  router.replace({ pathname: router.pathname, query: q }, undefined, { shallow: true });
                }}
              >
                ×
              </button>
            </div>
          ) : null}
          {loggedIn && showDemoCounters ? (
            <DemoPackCounts
              demo={demo}
              allowance={allowance}
              canOfferPacks={canOfferPacks}
              styles={styles}
              onBuy={() => router.replace({
                pathname: PATHS.CRITIQUE_TOOL,
                query: { ...router.query, buy: '1' }
              }, undefined, { shallow: true })}
            />
          ) : null}
          {loggedIn && !showDemoCounters ? (
            <div className={styles.counts} aria-live="polite">
              <span className={styles.countItem}>Critiqued (all-time) <strong>{countLabels.critiqued}</strong></span>
              <span className={styles.countItem}>This month <strong>{countLabels.month}</strong></span>
              <span className={`${styles.countItem} ${styles.countRemain}`}>Remaining credits <strong className={styles.allowance}>{countLabels.remaining}</strong></span>
              <a className={styles.backBtn} href={DASHBOARD_URL}>Back to Academy</a>
              {upgradeHref ? <a className={styles.upgradeLink} href={upgradeHref} target="_blank" rel="noopener noreferrer">Upgrade</a> : null}
              <button
                type="button"
                className={styles.buyBtn}
                onClick={() => router.replace({
                  pathname: PATHS.CRITIQUE_TOOL,
                  query: { ...router.query, buy: '1' }
                }, undefined, { shallow: true })}
              >
                Buy a critique pack
              </button>
            </div>
          ) : null}
          {upgradeNote ? <p className={styles.hint} style={{ marginTop: -6, marginBottom: 14 }}>{upgradeNote}{upgradeHref ? (<> <a className={styles.upgradeLink} href={upgradeHref} target="_blank" rel="noopener noreferrer">Upgrade</a></>) : null}</p> : null}

          <div className={styles.hero}>
            <h2>Get a mentor&rsquo;s critique of your photograph</h2>
            <p>Judged against what you intended, using Alan&rsquo;s Light &amp; Logic framework. No scores — a diagnosis and ranked next steps.</p>
          </div>

          {loggedIn == null ? (
            <div className={styles.bootLoad} role="status" aria-live="polite" data-testid="critique-boot-status">
              <div className={styles.bootSpinner} aria-hidden="true" />
              <p className={styles.bootLoadText}>Loading your critiques…</p>
              <div className={styles.bootBar}><span className={styles.bootBarFill} /></div>
            </div>
          ) : null}

          {reedit && loggedIn ? (
            <div style={{ border: '1.5px solid #E57200', borderRadius: 12, padding: '16px 18px', background: '#141008', marginBottom: 16, fontFamily: 'Arial, Helvetica, sans-serif' }}>
              <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#E57200' }}>
                Re-edit of &ldquo;{reedit.title}&rdquo;
                {reedit.created_at ? <span style={{ color: '#9ca3af', fontWeight: 400 }}> · critiqued {formatCritiqueWhen(reedit.created_at)}</span> : null}
              </p>
              <p style={{ margin: '8px 0 0', fontSize: 13, color: '#9ca3af' }}>
                Your re-edit will be judged against the same intention. {reeditCreditLine(allowance)}
              </p>
              <a href={hideDemoSales ? PATHS.CRITIQUE_DEMO : PATHS.CRITIQUE_TOOL} style={{ display: 'inline-block', marginTop: 8, fontSize: 13, color: '#E57200' }}>
                Want a different intention? Start a new critique instead.
              </a>
            </div>
          ) : null}

          {loggedIn === false ? (
            <CritiqueLoginEnded
              stuck={String(router.query.handoff || '') === '1'}
              resumeOpts={resumeOpts()}
              embedded
              demoHome={hideDemoSales ? PATHS.CRITIQUE_DEMO : null}
            />
          ) : null}

          {loggedIn && (demoBlocked || demoBlockedNoCredits) ? (
            <div className={styles.card}>
              <h2 className={styles.title} style={{ fontSize: 28 }}>
                {demo.status === 'Revoked'
                  ? 'This demo access has been revoked.'
                  : demo.status === 'Expired'
                    ? `Your demo ended on ${demo.expires_label}.`
                    : "You've used your demo"}
              </h2>
              <DemoPackCounts demo={demo} allowance={allowance} canOfferPacks={false} styles={styles} />
              {demo.status === 'Used up' ? (
                <p>Thanks for trying it. Your critiques stay here to read until {demo.expires_label}, then they&apos;re deleted.</p>
              ) : null}
              <button type="button" className={`${styles.btn} ${styles.btnOff}`} disabled aria-disabled="true">Get my critique</button>
              {canOfferPacks ? (
                <div style={{ marginTop: 20 }}>
                  <CritiquePacksPanel allowance={allowance} mode="out" isDemo={!!demo} onBusy={setBusy} />
                </div>
              ) : (
                <p className={styles.hint}>Want to go further? Reply to Alan&apos;s email.</p>
              )}
            </div>
          ) : null}

          {loggedIn && !demoBlocked && !demoBlockedNoCredits ? (
            <div className={styles.workGrid}>
              <div className={styles.mainCol}>
                <div className={styles.card}>
                  {showBuyPacksOnly ? (
                    <CritiquePacksPanel allowance={allowance} mode="buy" onBusy={setBusy} />
                  ) : null}
                  {showPackPanel && !showBuyPacksOnly ? (
                    <CritiquePacksPanel allowance={allowance} mode="out" isDemo={!!demo} onBusy={setBusy} />
                  ) : !blockUploadFlow ? (
                  <StepCard
                    n={1}
                    title="Choose your photo"
                    mode={stepMode(1, currentStep, stepDone)}
                    summary={file?.name || resumeName || 'Photo chosen'}
                    teaser="JPG only. Preparation stays on your device."
                    changeLabel="Change photo"
                    onChange={() => {
                      wipeChosenPhoto();
                      setFile(null);
                      setFileDims(null);
                      if (localPreview) URL.revokeObjectURL(localPreview);
                      setLocalPreview('');
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    currentRef={currentStepRef}
                  >
                    <p className={styles.stepHelp} data-ar-step-help="1">
                      JPG only. Preparation stays on your device. Large photos are resized automatically for the critique
                      (long edge capped at 4,000px) — larger files help with details.
                    </p>
                    {fileDims && Math.max(fileDims.w, fileDims.h) < 2000 ? (
                      <p className={styles.stepHelp} style={{ color: '#fbbf24', marginTop: 8 }}>
                        This file is small ({Math.max(fileDims.w, fileDims.h)} px). Fine detail like sharpness can&apos;t be fully checked; upload a larger JPG for a full technique check.
                      </p>
                    ) : null}
                    <input
                      ref={fileInputRef}
                      className={styles.fileInputHidden}
                      type="file"
                      accept=".jpg,.jpeg,image/jpeg"
                      onChange={onFile}
                      disabled={busy}
                    />
                    <div
                      className={`${styles.dropzone} ${dragOver ? styles.dropzoneActive : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => !busy && fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (!busy && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => { e.preventDefault(); if (!busy) setDragOver(true); }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={onDrop}
                    >
                      <div className={styles.dropIcon} aria-hidden="true">↑</div>
                      <div className={styles.dropTitle}>{file ? file.name : (demo ? 'Drop a JPG here or tap to choose' : 'Drop a JPG here or choose a file')}</div>
                      <p className={styles.dropSub}>{demo ? 'Your own photograph, up to 25 MB' : 'JPG only · prepared on your device · large files auto-resized'}</p>
                    </div>
                    {!file ? (
                      <p className={styles.hint}>
                        {demo && packLeft > 0 && (demo.photos_left || 0) <= 0
                          ? 'Drop a JPG here — this uses 1 pack critique.'
                          : (demo ? 'Each photo gets one critique and one re-edit critique.' : 'Choose a JPG to continue.')}
                      </p>
                    ) : null}
                  </StepCard>
                  ) : null}

                  {!blockUploadFlow ? (
                  <>
                  <div className={styles.uploadSplit}>
                    <StepCard
                      n={2}
                      title="Upload"
                      mode={stepMode(2, currentStep, stepDone)}
                      summary="Uploaded and ready."
                      teaser="Upload prepares the photo securely before the critique starts."
                      currentRef={currentStepRef}
                    >
                      <p className={styles.stepHelp}>Upload prepares the photo securely before the critique starts.</p>
                      <button className={styles.btn} disabled={!canUpload} onClick={() => uploadPhoto()}>
                        {busy && !uploaded ? 'Uploading…' : uploaded ? 'Uploaded' : 'Upload photo'}
                      </button>
                      {!file ? <p className={styles.hint}>Choose your photo first.</p> : null}
                      {file && !uploaded && !busy ? <p className={styles.hint}>Upload before continuing to Steps 3–5.</p> : null}
                      <UploadStatusBox />
                    </StepCard>
                    <aside className={styles.privacyCard}>
                      <h3>Your work stays yours</h3>
                      <ul>
                        <li><strong>Your original JPG never leaves your device.</strong> We only receive a resized working copy and nine small detail crops for the critique.</li>
                        <li>When the critique finishes, those large working files are <strong>deleted</strong>. We keep only small thumbs so you can reopen your result.</li>
                        <li>We don&rsquo;t sell, publish, or share your images. The critique exists for your learning only.</li>
                      </ul>
                    </aside>
                  </div>

                  {previewSrc ? (
                    <div className={styles.photoPreviewCard}>
                      <div className={styles.photoPreviewHead}>
                        <h2>Your photo</h2>
                        <span className={styles.photoPreviewMeta}>
                          {[file?.name || resumeName, fileDims ? `${fileDims.w} × ${fileDims.h}` : null, 'whole frame'].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                      <div className={styles.photoPreviewFrame}>
                        <img className={styles.photoPreviewImg} src={previewSrc} alt="" />
                      </div>
                    </div>
                  ) : null}

                  {reedit ? (
                    <StepCard
                      n="3–4"
                      title="Locked from your first critique"
                      mode={stepDone[3] && currentStep !== 3 ? 'done' : 'later'}
                      summary={reedit.intention}
                      teaser="Genre and intention stay the same so this re-edit is judged against your original goal."
                      currentRef={currentStepRef}
                    >
                      <p className={styles.stepHelp}>
                        Genre and intention stay the same so this re-edit is judged against your original goal.
                        Already edited is set to yes automatically.
                      </p>
                      <div style={{ background: '#000', border: '1px solid #4a5565', borderRadius: 10, padding: '12px 14px' }}>
                        <p style={{ margin: 0, fontSize: 16, color: '#fff' }}>&ldquo;{reedit.intention}&rdquo;</p>
                        <p style={{ margin: '6px 0 0', fontSize: 12, color: '#aeb6c2' }}>
                          {intentionSourceTag(reedit.intention_source)} · not editable here.
                        </p>
                      </div>
                    </StepCard>
                  ) : (
                    <>
                      <StepCard
                        n={3}
                        title="Genre & editing"
                        mode={stepMode(3, currentStep, stepDone)}
                        summary={`${genre || 'Not sure / let the critique decide'} · ${edited === 'yes' ? 'Already edited' : 'Not edited'}`}
                        teaser="Genre helps the critique use the right language for your subject. Say whether the photo is already edited."
                        onChange={() => setEditingStep(3)}
                        currentRef={currentStepRef}
                      >
                        <p className={styles.stepHelp}>
                          Genre helps the critique use the right language for your subject. Saying whether the photo is already
                          edited steers feedback toward composition and storytelling (if edited) or capture decisions (if not).
                        </p>
                        <div className={styles.row}>
                          <div style={{ flex: 1, minWidth: 180 }}>
                            <label className={styles.label}>Genre (optional)</label>
                            <select className={styles.select} value={genre} onChange={(e) => setGenre(e.target.value)} disabled={!uploaded || busy || awaitingIntention}>
                              <option value="">Not sure / let the critique decide</option>
                              {GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
                            </select>
                          </div>
                          <div style={{ flex: 1, minWidth: 180 }}>
                            <label className={styles.label}>Already edited?</label>
                            <select className={styles.select} value={edited} onChange={(e) => setEdited(e.target.value)} disabled={!uploaded || busy || awaitingIntention}>
                              <option value="no">No</option>
                              <option value="yes">Yes, this is my finished edit</option>
                            </select>
                          </div>
                        </div>
                        {!uploaded ? <p className={styles.hint}>Upload your photo first.</p> : null}
                        <button
                          className={styles.btn}
                          type="button"
                          style={{ marginTop: 12 }}
                          disabled={!uploaded || busy}
                          onClick={() => { setGenreDone(true); setEditingStep(null); }}
                        >
                          Continue to Step 4
                        </button>
                      </StepCard>

                      <StepCard
                        n={4}
                        title={awaitingIntention ? 'Your intention' : 'Your intention (optional)'}
                        mode={stepMode(4, currentStep, stepDone)}
                        summary={
                          awaitingIntention && intentionPicked
                            ? (ownIntention.trim() || selectedChoice)
                            : (intentionSkipped ? 'Skipped' : (intention.trim() || 'Intention saved'))
                        }
                        teaser="What did you want the viewer to notice or feel?"
                        onChange={() => setEditingStep(4)}
                        currentRef={currentStepRef}
                      >
                        {awaitingIntention ? (
                          <>
                            <p className={styles.stepHelp}>
                              Here are 3 suggestions based on your photo. Pick the one closest to what made you stop, or write your own.
                            </p>
                            {choices.map((c, i) => {
                              const selected = selectedChoice === c && !ownIntention.trim();
                              return (
                                <button
                                  key={`${i}-${c.slice(0, 24)}`}
                                  type="button"
                                  className={`${styles.intentionOpt} ${selected ? styles.intentionOptSel : ''}`}
                                  disabled={busy}
                                  onClick={() => {
                                    setSelectedChoice(c);
                                    setOwnIntention('');
                                    setIntentionSource(`suggested_${i + 1}`);
                                    setChoiceError('');
                                    setEditingStep(null);
                                  }}
                                >
                                  <span className={styles.intentionRadio} aria-hidden="true" />
                                  <span><strong>{i + 1}.</strong> {c}</span>
                                  {selected ? <span className={styles.intentionChoiceTag}>YOUR CHOICE</span> : null}
                                </button>
                              );
                            })}
                            <label className={styles.label}>Or write my own</label>
                            <textarea
                              className={styles.textarea}
                              placeholder="What made you stop, and what did you want the viewer to notice or feel?"
                              value={ownIntention}
                              disabled={busy}
                              onChange={(e) => {
                                setOwnIntention(e.target.value);
                                setSelectedChoice(null);
                                setIntentionSource('own_written');
                                setChoiceError('');
                                setEditingStep(null);
                              }}
                            />
                            <p className={styles.hint}>Choosing one of the 3, or typing your own, replaces the other.</p>
                            <button
                              className={styles.btn}
                              type="button"
                              style={{ marginTop: 12 }}
                              disabled={!intentionPicked || busy}
                              onClick={() => startCritique()}
                            >
                              Continue with this intention
                            </button>
                          </>
                        ) : (
                          <>
                            <p className={styles.stepHelp}>
                              An intention tells the critique what you wanted the viewer to notice or feel. That keeps the feedback
                              focused on your goal, not a generic checklist. Write it here if you already know it.
                            </p>
                            <p className={`${styles.stepHelp} ${styles.stepHelpCue}`}>
                              Not sure? Press &ldquo;Skip this step&rdquo;. When you start Step 5, the tool will suggest 3 intentions to choose from, or you can write your own then.
                            </p>
                            <textarea
                              className={styles.textarea}
                              placeholder="What made you stop, and what did you want the viewer to notice or feel?"
                              value={intention}
                              onChange={(e) => setIntention(e.target.value)}
                              disabled={!uploaded || busy}
                            />
                            {!uploaded ? <p className={styles.hint}>Upload your photo first.</p> : null}
                            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                              <button
                                className={styles.btn}
                                type="button"
                                disabled={!uploaded || busy}
                                onClick={() => {
                                  setIntentionSkipped(!intention.trim());
                                  setIntentionDone(true);
                                  setEditingStep(null);
                                }}
                              >
                                Continue
                              </button>
                              <button
                                className={styles.btnGhost}
                                type="button"
                                disabled={!uploaded || busy}
                                onClick={() => {
                                  setIntentionSkipped(true);
                                  setIntentionDone(true);
                                  setEditingStep(null);
                                }}
                              >
                                Skip this step
                              </button>
                            </div>
                          </>
                        )}
                        {(awaitingIntention || retryId) && (error || choiceError) ? (
                          <div className={styles.error} style={{ marginTop: 10 }}>{choiceError || error}</div>
                        ) : null}
                        {retryId && !busy ? (
                          <button className={styles.btnGhost} style={{ marginTop: 10 }} type="button" onClick={() => tryAgain()}>
                            Try again
                          </button>
                        ) : null}
                      </StepCard>
                    </>
                  )}

                  {error && !(awaitingIntention || (retryId && !intention.trim())) ? <div className={styles.error}>{error}</div> : null}

                  <StepCard
                    n={5}
                    title="Start Critique Assessment"
                    mode={stepMode(5, currentStep, stepDone)}
                    summary="Ready to run"
                    teaser={reeditCreditLine(allowance)}
                    currentRef={currentStepRef}
                  >
                    <p className={styles.stepHelp}>
                      {reedit
                        ? 'Starts the re-edit critique against your locked intention from the first version.'
                        : awaitingIntention
                          ? 'Runs the full critique against the intention you\'ve chosen in Step 4.'
                          : 'Starts the assessment. If Step 4 was left blank, you’ll next choose from 3 suggested intentions (or write your own).'}
                    </p>
                    <p className={styles.hint}>{reeditCreditLine(allowance)}</p>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button
                        className={styles.btn}
                        type="button"
                        data-start-critique
                        disabled={!canStart}
                        onClick={() => startCritique()}
                      >
                        {busy && uploaded
                          ? 'Working…'
                          : (reedit
                            ? 'Start re-edit critique'
                            : (awaitingIntention ? 'Continue with this intention' : (hideDemoSales ? 'Get my critique' : 'Start Critique Assessment')))}
                      </button>
                    </div>
                    {!uploaded ? <p className={styles.hint}>Upload your photo first.</p> : null}
                  </StepCard>
                  </>
                  ) : null}
                  <ProgressModal />
                </div>
              </div>

              {hideDemoSales ? null : (
              <aside>
                <WhatYoullGet />
              </aside>
              )}
            </div>
          ) : null}

          <div className={styles.historyCard}>
            <h2>Previous critiques</h2>
            {!listReady ? (
              <div className={styles.bootLoadInline} role="status" aria-live="polite">
                <div className={styles.bootSpinner} aria-hidden="true" />
                <p className={styles.listMeta}>Loading your critiques…</p>
              </div>
            ) : !items.length ? (
              <p className={styles.listMeta}>None yet.</p>
            ) : null}
            {listReady ? items.map((it) => (
              <div key={it.id} className={styles.listItem}>
                <a className={styles.listMain} href={`/tools/photo-critique/${it.id}`}>
                  {it.thumb_url ? <img className={styles.thumb} src={it.thumb_url} alt="" /> : <div className={styles.thumb} />}
                  <div>
                    <div className={styles.listTitle}>{it.genre || 'Critique'} · {statusLabel(it.status)}</div>
                    <div className={styles.listMeta}>{formatCritiqueWhen(it.created_at)}</div>
                  </div>
                </a>
                <button
                  type="button"
                  className={styles.listDelete}
                  disabled={!!hidingId}
                  onClick={() => hideCritique(it.id)}
                  aria-label="Remove from list"
                  title="Remove from list (does not refund credits)"
                >
                  {hidingId === it.id ? '…' : 'Remove'}
                </button>
              </div>
            )) : null}
            {historyTotal > 5 ? (
              <div className={styles.pager}>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={historyPage <= 1 || !!hidingId}
                  onClick={() => refreshList(historyPage - 1)}
                >
                  Previous
                </button>
                <span className={styles.pagerMeta}>
                  Page {historyPage} of {historyTotalPages}
                </span>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={historyPage >= historyTotalPages || !!hidingId}
                  onClick={() => refreshList(historyPage + 1)}
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
