/** One source of truth for alanranger.com routing URLs. Snippets copy PATHS in a SITE PATHS block. */

const SITE_ORIGIN = String(
  process.env.NEXT_PUBLIC_SITE_ORIGIN || process.env.SITE_ORIGIN || 'https://www.alanranger.com'
).replace(/\/$/, '');

const APP_ORIGIN = String(
  process.env.NEXT_PUBLIC_APP_ORIGIN || process.env.ACADEMY_API_BASE_URL || 'https://alanranger-modules.vercel.app'
).replace(/\/$/, '');

const PATHS = {
  CRITIQUE_PAGE: '/academy/photo-critique-review',
  CRITIQUE_PAGE_LEGACY_PATHS: ['/photo-critique-review', '/photo-critique-test'],
  PHOTO_CRITIQUE_ONLINE: '/photo-critique-online',
  CRITIQUE_TOOL: '/tools/photo-critique',
  CRITIQUE_DEMO: '/tools/photo-critique/demo',
  CRITIQUE_DEMO_EMAIL_IMG: '/email/critique-demo',
  CRITIQUE_DEMO_INVITE_EMAIL_STEPS: '/critique-demo/invite-email',
  CRITIQUE_SHARE: '/tools/photo-critique/share',
  ACADEMY_LOGIN: '/academy/login',
  ACADEMY_DASHBOARD: '/academy/dashboard',
  ACADEMY_HOME: '/academy',
  ACADEMY_CHECKOUT: '/academy/checkout',
  BOOK_COURSE: '/book-a-photography-course-near-me',
  COLOUR_TEST: '/blog-on-photography/take-the-on-line-colour-test',
  FREE_ONLINE_COURSE: '/free-online-photography-course'
};

function abs(path) {
  const p = String(path || '').startsWith('/') ? path : `/${path}`;
  return `${SITE_ORIGIN}${p}`;
}

const ROUTING_PATHS = Object.values(PATHS).flatMap((v) => (Array.isArray(v) ? v : [v]));

function appAbs(path) {
  const p = String(path || '').startsWith('/') ? path : `/${path}`;
  return `${APP_ORIGIN}${p}`;
}

const GOOGLE_REVIEW_URL = 'https://g.page/r/CX5PMdGA5IP6EAI/review';
const ZOOM_LESSON_URL = 'https://Schedule-Me-Alan-Ranger.as.me/?appointmentType=category:1-2-1%20Private%20Lesson%20Online%20-%20Zoom';

function bookingAcademyTrialUrl() {
  return `${abs(PATHS.FREE_ONLINE_COURSE)}?src=booking-email`;
}

const EMAIL_ASSET_ORIGIN = String(
  process.env.EMAIL_ASSET_ORIGIN
  || 'https://dqrtcsvqsfgbqmnonkpt.supabase.co/storage/v1/object/public/critique-email-public'
).replace(/\/$/, '');

function emailLogoUrl() {
  return `${EMAIL_ASSET_ORIGIN}/static/alan-ranger-logo-white.png`;
}

function emailInviteStepUrl(n) {
  return `${EMAIL_ASSET_ORIGIN}/static/step-${Number(n)}.jpg?v=5`;
}

function emailPublicThumbUrl(filename) {
  return `${EMAIL_ASSET_ORIGIN}/thumbs/${String(filename || '').replace(/^.*[/\\]/, '')}`;
}

function packCheckoutQuery(outcome, credits) {
  const status = outcome === 'cancelled' ? 'cancelled' : 'ok';
  const q = new URLSearchParams({ pack: status });
  const n = Number(credits);
  if (status === 'ok' && Number.isFinite(n) && n > 0) q.set('n', String(n));
  return q.toString();
}

function packCheckoutAudience(memberId, via) {
  if (String(memberId || '').startsWith('demo_')) return 'demo';
  if (via === 'memberstack') return 'member';
  return 'app';
}

function packCheckoutReturnUrl(outcome, opts) {
  const credits = opts && opts.credits;
  const audience = (opts && opts.audience) || 'member';
  const q = packCheckoutQuery(outcome, credits);
  if (audience === 'demo') return `${appAbs(PATHS.CRITIQUE_DEMO)}?${q}`;
  if (audience === 'app') return `${appAbs(PATHS.CRITIQUE_TOOL)}?${q}`;
  const tool = `${appAbs(PATHS.CRITIQUE_TOOL)}?${q}`;
  return `${abs(PATHS.CRITIQUE_PAGE)}?return=${encodeURIComponent(tool)}`;
}

/** Admin / member-critique return URLs on the Academy app only. */
function isAllowedAppReturn(url) {
  try {
    const u = new URL(url);
    if (u.origin !== APP_ORIGIN) return false;
    return u.pathname.startsWith('/academy/admin') || u.pathname.startsWith('/tools/photo-critique');
  } catch (_e) {
    return false;
  }
}

module.exports = {
  SITE_ORIGIN,
  APP_ORIGIN,
  HOME_URL: SITE_ORIGIN,
  PATHS,
  ROUTING_PATHS,
  abs,
  appAbs,
  isAllowedAppReturn,
  CRITIQUE_PAGE: PATHS.CRITIQUE_PAGE,
  CRITIQUE_PAGE_LEGACY_PATHS: PATHS.CRITIQUE_PAGE_LEGACY_PATHS,
  CRITIQUE_PAGE_URL: abs(PATHS.CRITIQUE_PAGE),
  PHOTO_CRITIQUE_ONLINE: PATHS.PHOTO_CRITIQUE_ONLINE,
  PHOTO_CRITIQUE_ONLINE_URL: abs(PATHS.PHOTO_CRITIQUE_ONLINE),
  CRITIQUE_TOOL: PATHS.CRITIQUE_TOOL,
  CRITIQUE_TOOL_URL: appAbs(PATHS.CRITIQUE_TOOL),
  CRITIQUE_DEMO: PATHS.CRITIQUE_DEMO,
  CRITIQUE_DEMO_URL: appAbs(PATHS.CRITIQUE_DEMO),
  packCheckoutAudience,
  packCheckoutReturnUrl,
  critiqueShareUrl: (token) => appAbs(`${PATHS.CRITIQUE_SHARE}/${encodeURIComponent(token)}`),
  critiqueResultUrl: (id) => appAbs(`${PATHS.CRITIQUE_TOOL}/${encodeURIComponent(id)}`),
  critiqueReeditUrl: (id, inviteToken) => (inviteToken
    ? appAbs(`${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(inviteToken)}&parent=${encodeURIComponent(id)}`)
    : appAbs(`${PATHS.CRITIQUE_TOOL}?parent=${encodeURIComponent(id)}`)),
  critiqueDemoHomeUrl: (inviteToken) => (inviteToken
    ? appAbs(`${PATHS.CRITIQUE_DEMO}?invite=${encodeURIComponent(inviteToken)}`)
    : appAbs(PATHS.CRITIQUE_TOOL)),
  EMAIL_ASSET_ORIGIN,
  emailLogoUrl,
  emailInviteStepUrl,
  emailPublicThumbUrl,
  LOGIN_URL: abs(PATHS.ACADEMY_LOGIN),
  DASHBOARD_URL: abs(PATHS.ACADEMY_DASHBOARD),
  ACADEMY_HOME_URL: abs(PATHS.ACADEMY_HOME),
  BOOK_COURSE_URL: abs(PATHS.BOOK_COURSE),
  BOOK_121_URL: abs(PATHS.BOOK_COURSE),
  CHECKOUT_URL: abs(PATHS.ACADEMY_CHECKOUT),
  COLOUR_TEST: PATHS.COLOUR_TEST,
  COLOUR_TEST_URL: abs(PATHS.COLOUR_TEST),
  GOOGLE_REVIEW_URL,
  ZOOM_LESSON_URL,
  bookingAcademyTrialUrl
};