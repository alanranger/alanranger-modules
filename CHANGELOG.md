# Changelog - Academy Assessment System

All notable changes to this project will be documented in this file.

---

## [2026-12-29] - Critique boot spinner no longer blocks the form forever

**Change:** `/tools/photo-critique` shows the upload form as soon as the session is known. The looping bar only covers the wait for login, the 8s give-up timer is not tied to router.isReady, and the list fetch times out so Previous critiques cannot spin forever.

**Paste:** none (Next.js page).

---

## [2026-12-29] - Login: no auto-billing applies to the trial only

**Change:** `/academy/login` price strip puts “No auto-billing” next to the trial, not after the membership prices. Reassurance ¶2 now says memberships renew until cancelled.

**Paste:** Login snippet v6.1 on `/academy/login`.

---

## [2026-12-29] - Monthly copy on login, modules map, and lifecycle emails

**Change:** `/academy/login` adds Monthly £8.99 (navy) between Trial and Annual (green), with an annual-member dashboard guard. Modules map paid divider says membership (monthly or annual). Saved trial/REWIND templates include `{{monthlyOfferBlock}}` (empty while the flag is off).

**Paste:** Login snippet v6 on `/academy/login`. Foundation snippet v2 on `/academy/online-photography-course`.

---

## [2026-12-29] - Critique page boot spinner while list loads

**Change:** `/tools/photo-critique` no longer shows a blank form and “None yet.” while the session and list are still fetching. Spinner + bar until records are in.

**Paste:** none (Next.js page).

---

## [2026-12-29] - Annual+monthly double plan: prefer annual, cancel extra monthly

**Change:** Dashboard picks annual when both plans are live (Memberstack lists monthly first). Switch-to-annual is hidden on a double plan. Monthly checkout from the dashboard aborts if annual is already active. Stripe webhook cancels the monthly sub immediately if annual is already billing, and writes `academy_plan_alerts`.

**Paste:** Dashboard snippet v2. Landing monthly button is Claude’s (logged-in annual must go to dashboard, not Checkout).

**Tests:** `tests/academy-pricing.test.mjs`

---

## [2026-12-29] - Retire Cursor landing pricing snippet

**Change:** `academy-landing-pricing-cards-snippet.html` is **do not paste**. Claude owns `/free-online-photography-course` (S9 Choose your access). `GET /api/academy/pricing` JSON shape unchanged.

**Paste:** Academy pages only — dashboard v2, `/academy/trial-expired`, `/academy/upgrade`. Not the landing page.

---

## [2026-12-29] - Academy monthly plan £8.99 behind admin switch

**Change:** Monthly membership (`pln_academy-monthly-membership-m45qt0c1z`, Stripe `price_1Us0Hu4mPKLoo2btvqp0l6IL`, £8.99, 1 critique/month) sits alongside £79 annual. `classifyPlan` is ID-based. Paid+ACTIVE no longer defaults to annual. Admin green/grey **Monthly offer** banner (default **OFF**). Annual members never see monthly. Switch-to-annual confirm: monthly stops when annual pays.

**Paste:** Dashboard snippet v2 after deploy. Trial-expired + upgrade snippets when Alan turns the switch on. Landing page is Claude’s (not this repo).

**Tests:** `tests/academy-pricing.test.mjs`

---

## [2026-12-14] - Composition exams v2 + shuffle answers on all 30 exams

**Problem:** Composition & Creative banks had the correct answer in option 0 for almost every question, and exams 1–6 no longer matched the Oct 2026 articles. Existing passes had to stay put.

**Change:**
- Install v2 JSON for `c2-01`…`c2-15` (10 questions, pass 80%). Archive v1 at `modules/v1/`.
- New attempts record `details.bankVersion` (2 for Composition, 1 for Foundation). Legacy rows without it are treated as v1.
- Shuffle option order on every attempt for all 30 exams. Radios and marking use stable option IDs, not display index.
- View results / PDFs load the bank version from the attempt. Existing `module_results_ms` rows are not updated.

**Paste:** exams Foundation **v2.2.0** and Cert2 **v2.2.0** on `/academy/photography-exams-certification`. JSON banks go live via GitHub Pages on push.

**Tests:** `tests/exam-bank.test.mjs`, `tests/exam-shuffle.spec.mjs`

---

## [2026-12-14] - Foundation active days are all activity days, not trial-only

**Problem:** Foundation “3 active days” counted distinct login/module/exam days only in the **first 14 days of trial**. Annual members who log in daily still showed 1 of 3 (Alan: 1 day in 6–20 Feb, 61 login days overall).

**Change:** Gate counts distinct activity days from trial/signup start with no 14-day cap. Dashboard `engagement-summary` (`distinctActiveDaysFirst14d` field kept for snippets) uses the same all-time day count. Email copy no longer says “first two weeks”. Badge requirements modal (Dashboard D **v2.2.4**, paste) summary matches: three days after join, not the trial fortnight. Practitioner / Certified / Graduate / Master still use the same module, exam, month and points gates.

**Tests:** `tests/academy-active-days.test.mjs`, `tests/badge-gates.test.mjs`

---

## [2026-10-18] - Admin refresh: surface Memberstack rate-limit errors

**Problem:** Admin “Refresh Data” returned HTTP 500 `{ "error": "Unknown error" }` in ~6s. Memberstack rate-limits by *throwing a string* (`"Too many requests, please try again later."`). The catch used `err?.message`, which is undefined for string throws, so the UI hid the real cause. Concurrent retrieve (8-wide) also provoked the limit quickly.

**Fix:**
- `formatErr()` handles string / `{message}` / `{error}` throws
- Retry with backoff on rate limits; concurrency 8 → 2; pause between pages
- Paginate with `endCursor` + `hasNextPage` (Memberstack Admin SDK 1.7)
- `pages/api/admin/refresh.js` delegates to `api/admin/refresh.js` with `maxDuration: 300`

**Files:** `api/admin/refresh.js`, `pages/api/admin/refresh.js`, `lib/refreshErrors.js`, `tests/refresh-format-err.test.js`

---

## [2026-10-12] - Hourly refresh: skip unchanged module_open upserts

**Problem:** `/api/admin/refresh` (hourly cron) re-upserted every Memberstack `module_open` for every member (~1,685 Supabase API calls/hour → ~1.4M/month). Admin/member dashboards only need new or newer opens; live clicks already write via `track-tile-open`.

**Fix:** Load existing `academy_events` for the page of members, upsert only when the path is missing or Memberstack `lastAt` is newer. Still upserts `ms_members_cache` every hour. Response adds `events_skipped`.

**Files:** `api/admin/refresh.js`, `lib/refreshModuleOpenDiff.js`, `tests/refresh-module-open-diff.test.js`, mirrored under `alanranger-modules/`.

---

## [2026-05-31] - Dashboard + Modules Map layout fixes (live verified)

### Fixed

**Dashboard (`/academy/dashboard`)**

| Version | File | Change |
|---------|------|--------|
| **H 1.4.34** | `academy-header-elements-squarespace-snippet-v1.html` | Pin-stack: black header banner only stays fixed; Your Journey strip scrolls in page flow |
| **H 1.4.35** | header | Phantom 71px SQSP nav gap removed (`getSqspNavOffset()` → 0 on Academy pages) |
| **H 1.4.36** | header | Hide footer-router `#arp-academy-pill` on dashboard (pill overlapped header after offset fix) |
| **S 1.3.73** | `academy-do-next-strip-squarespace-snippet-v1.html` | Journey strip no longer fixed; removed strip spacer jump |
| **S 1.3.74** | strip | Dashboard scroll-through fix — SQSP nav offset 0 when Academy chrome hidden |

**Modules Map (`/academy/online-photography-course`)**

| Version | File | Change |
|---------|------|--------|
| **H 1.4.37** | header | Skip global header mount on foundation path (page snippet owns placement) |
| **H 1.4.38** | header | `applyFoundationHeaderLayout()` — layout sync keeps fixed header on `ar-fp-live-shell`; gap CSS |
| **FP 1.0.53** | `academy-foundation-page-squarespace-snippet-v1.html` | Fixed header flush top; hide orphan page sections; hub padding via `--ar-fp-header-height`; `bootAppShell()` no longer calls `__arAcademyLayout.schedule()`; header relocated to `#siteWrapper` first child |

### Deployment notes

- **Footer router:** site-wide footer left on **v4.3.3** — dashboard pill hidden via header CSS (H 1.4.36). Optional future swap: `academy-stable-routing-ui-suppression-v4.3.4.html` (surgical replace only).
- **Alan paste (live):** H 1.4.38 → Header injection; FP 1.0.53 → Modules Map page block. Visually confirmed 2026-05-31.

### Docs

- `docs/handoff/ACADEMY-LAYOUT-ARCHITECTURE-2026-05-31.md` (new)
- Updated `FOUNDATION-PAGE-HANDOVER-LATEST.md`, `CURSOR-AGENT-HANDOVER.md`, `QUICK_REFERENCE.md`, `README.md`

---

## [2026-06-10] - Cert 2 Stages 1–3 (registry, progress API, dashboard tile)

### Changed (real repo files — see `Docs/CERT2-STAGED-BUILD-FILES.md`)

| Stage | Files |
|-------|-------|
| 1 | `lib/academy-exam-modules.js` |
| 2 | `api/exams/progress.js` |
| 3 | `Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html`, `lib/academy-dashboard-catalog.js`, `scripts/audit-dashboard-links.mjs` |

### Paste (Alan)

- **D 1.3.29** → `/academy/dashboard` code block 2 (`academy-dashboard-squarespace-snippet-v1.html`)

### Not started

- Stage 4: `academy-foundation-page-squarespace-snippet-v1.html` (modules map)
- Stage 5: `academy-do-next-strip-squarespace-snippet-v1.html`

---

## [2026-06-08] - Bookmark B 1.3.17: lesson page background white

### Changed
- **Bookmark B 1.3.17:** Revert `body.ar-academy-lesson` background `#f1efe9` → `#ffffff` (fixes patchy seams around in-article images on ~45 Foundation lesson pages)

### Paste
- **B 1.3.17** → Blog/article template (Will Myers snippet-loader block)

---

## [2026-06-08] - Foundation page FP 1.0.36–1.0.43 (Modules Map)

### Added / changed
- **Foundation / Modules Map page** (`/academy/online-photography-course/`) — built via `scripts/build-foundation-page-snippet.mjs`
- **FP 1.0.36–38:** Google reviews badge in sticky header; removed standalone “Leave a review” control
- **FP 1.0.39–40:** Collapsible top panels + map sections (shared chevron + hide/show)
- **FP 1.0.41:** Single members divider; Exams + Practice Packs + Checklists as collapsible map sections; Exams trial-accessible above divider
- **FP 1.0.42:** Unified progress labels on all members-only sections (`N/total opened`; trial: `Paid only · 0/N opened`)
- **FP 1.0.43:** Divider copy — “Paid Members-only modules & resources” / annual membership subline
- **Module meta tooltips:** `lib/academy-module-meta-descriptions.js` + build script
- **Dashboard D 1.3.24–1.3.27:** Catalog metrics layout (stats + footnote under gauge)
- **Strip S 1.3.56 / Header H 1.4.33:** Journey strip column alignment with dashboard

### Paste
- **FP 1.0.43** → Modules Map page Code Block
- **H 1.4.33, S 1.3.56, D 1.3.27, B 1.3.16** → dashboard + blog (if not already live)

### Docs
- `docs/handoff/FOUNDATION-PAGE-HANDOVER-LATEST.md`
- `docs/handoff/NEW-CHAT-START-PROMPT.md`
- Updated `docs/handoff/CURSOR-AGENT-HANDOVER.md`

### Git
- `a96ace3` — FP 1.0.42 committed; **1.0.43 + handover docs may be local-only**

---

### Changed
- **Shared `AdminSessionCacheProvider`** wraps all `/academy/admin/*` routes — in-memory + sessionStorage (5 min) survives tab switches without refetch spinner
- Ghost + Members directory hydrate instantly when returning to a tab; background revalidate still runs
- Server members API cache TTL increased to 5 minutes

---

## [2026-06-07] - Ghost admin: fast member directory load

### Fixed
- **`/api/admin/members?for_ghost=1`** — dedicated fast path (skips full event scan, Stripe, hue, bookmarks pipeline)
- Loads slim cache rows + chunked exam-pass counts + 90-day activity window only
- Server response cache enabled for ghost list (120s, same as members API)
- **Ghost UI** — sessionStorage stale-while-revalidate (2 min) for instant repeat tab visits

### Deploy
- Vercel auto-deploy from `main` — no Squarespace paste

---

## [2026-06-07] - Dashboard D 1.3.15: modules grid ReferenceError fix (CRITICAL)

### Fixed
- **Modules grid empty on normal dashboard** — `dashboardGhostMode` was declared in the auth/guard script IIFE but referenced from the separate module-progress IIFE (added in D 1.3.13). `renderModuleProgress()` threw `ReferenceError` before reaching cube DOM render; exams grid (first IIFE) was unaffected.
- **Fix:** `globalThis.__arDashboardGhostMode` shared flag; both IIFEs read/write the same property.
- Ghost session clear (D 1.3.14), grid ghost-awareness, and write guards retained.

### Paste
- **Dashboard D 1.3.15** + **Header H 1.4.18** (stamp). Strip S 1.3.48 unchanged — re-paste only if not yet on 1.3.48.

---

## [2026-06-07] - Strip S 1.3.48 + Dashboard D 1.3.14: ghost session lifecycle (regression fix)

### Fixed
- **Stale ghost leak** — `ar_ghost_context_v1` no longer activates ghost mode on a plain `/academy/dashboard` load (no `?ghost=` / `?ghostEmail=`)
- **Strip** — ghost is URL-param-driven; session key cleared when URL has no ghost params; set only while params present (for exam cross-links via `buildExamPageUrl`)
- **Dashboard** — `clearGhostSessionContext()` on normal load path

### Lifecycle rule
- **Ghost begins:** admin opens `?ghost=` or `?ghostEmail=` (View Dashboard / ghost login)
- **Ghost persists:** session key holds context for same-tab links (exams) that append params from session
- **Ghost ends:** dashboard loads without ghost URL params → session cleared → normal `getCurrentMember`

### Paste
- **Strip S 1.3.48** + **Dashboard D 1.3.14** + **Header H 1.4.17** (stamp). No Vercel deploy required.

---

## [2026-06-07] - Strip S 1.3.47 + Dashboard D 1.3.13: ghost module-count sync + grid ghost-awareness

### Fixed
- **Do-next strip** — `modulesOpened` status line now matches `gateStats.totalModulesOpened` (both use the same 60-module `getOpenedSet` filter; stray non-module keys no longer inflate gateStats)
- **Dashboard modules grid** — ghost mode invalidates stale `__arMsReader` admin cache and prefetches ghost member bundle before `run()` / `renderModuleProgress()`; grid cubes and "X/60 opened" reflect the ghosted member
- **Dashboard write guards** — `dashboardGhostMode` suppresses cube/pack/checklist beacons, Memberstack persists, and history-backfill saves in ghost mode
- **Checklists** — fixed typo `navigateCubeOpen` → `navigateModuleCubeOpen` (checklist clicks were no-ops)

### Builds on
- S 1.3.46 `ghostMode` / `idSource` invariant (all three ghost paths)

### Paste
- **Strip S 1.3.47** + **Dashboard D 1.3.13** + **Header H 1.4.16** (stamp). No Vercel deploy required.

---

## [2026-06-07] - Strip S 1.3.46: ghostMode flag sync + write-guard invariant

### Fixed
- **Do-next strip** — `ghostMode` / `ghostMemberId` now stay in sync with `idSource` (`ghost_*` ↔ `ghostMode === true` ↔ `ghostMemberId` set)
- When `ghost-login` JSON fetch fails, read-only ghost mode is preserved (was clearing `ghostMode` while `resolveMemberId` still returned `ghost_url`)
- `trackPageView` also checks `doNextRuntime.ghostMode` (defence in depth)
- Debug hook adds `writesSuppressed: true` in ghost mode

### Paste
- **Strip S 1.3.46** + **Header H 1.4.15** (stamp only). No Vercel deploy required.

---

## [2026-06-07] - Strip S 1.3.45: ghost mode member-id resolution

### Fixed
- **Do-next strip** honours `?ghost=` / `?ghostEmail=` and `sessionStorage` key `ar_ghost_context_v1` (same as dashboard)
- Ghost mode loads member JSON via existing `/api/admin/ghost-login` (admin `X-Memberstack-Id` guard unchanged)
- `window.__arDoNextStrip.memberId` equals ghost id; exposes `ghostMode` + `ghostMemberId`
- All writes suppressed in ghost mode: page-view, tile-open beacon, assignment persist

### Paste
- **Strip S 1.3.45** + **Header H 1.4.14** (stamp only). No Vercel deploy required.

---

## [2026-06-07] - Admin badge level on all member tables

### Added
- **Badge level column** on all admin tabs that list members: **Members**, **Ghost**, **Exams**, **Engagement** (top engaged), **Overview** (top members), plus member detail and active-now strip
- **`components/admin/BadgeLevelCell.js`** — shared read-only badge pill (gold ★ for Master, paused hint)
- **`/api/admin/members`** — badge fields on every list response (not Ghost-only); sortable via `badge_level`

### Changed
- **`/api/admin/progress`**, **`/api/admin/engagement`**, **`/api/admin/top-members`**, **`/api/admin/members-active-now`**, **`/api/admin/members/[id]`** — attach degraded table badge via `attachTableBadgeFields`

---

## [2026-06-07] - Admin Ghost badge level column + gate breakdown

### Added
- **Ghost admin (`/academy/admin/ghost` v1.1.0)** — sortable **Badge level** column (Enrolled → Master, gold ★ for Master)
- **Per-member gate breakdown** — expand any row for Foundation / Practitioner / Certified / Graduate / Master inputs (read-only)
- **`lib/admin-gate-stats.js`** — reuses `lib/academy-badge-gates.js` (single source of truth)
- **`/api/admin/member-badge-breakdown`** — full breakdown via `engagement-summary?window=all` fields + gate logic

### Performance
- Table badge: Memberstack JSON + exams only (`engagementDegraded` for Foundation active-days); full breakdown on row expand only

## [2026-06-06] - Dashboard bounce fix baseline (D 1.3.9 + D 1.3.10)

### Fixed
- **B3 login bounce** — fast return from module article to dashboard no longer lands on `/academy/login`
- **Memberstack read flood** — ~78 paired `getCurrentMember`/`getMemberJSON` calls per dashboard load reduced to ~1–2 via `globalThis.__arMsReader`
- **Article page MS hammering** — bookmark/lesson widget stopped retry/mutation loops that triggered MS Network Errors

### Added
- **D 1.3.9** session-cached access (`accessConfirmed` in `ar-dashboard-session-v1`, 4h TTL)
- **D 1.3.10** shared MS reader bundle across header, dashboard, strip, and bookmark snippets
- **Restore point** — `RESTORE_POINT_2026-06-06-D-1.3.10.md`, handoff docs in `docs/handoff/`
- **Regression tests** — `scripts/test-dashboard-bounce-scenarios.mjs`, `scripts/test-dashboard-cube-clicks.mjs`

### Live snippet versions
- Header **H 1.4.4** · Strip **S 1.3.34** · Dashboard **D 1.3.10** · Bookmark **B 1.3.4**

### Git commits
- `0387920` D 1.3.9 · `5e000d5`/`7b0fc0b` D 1.3.10 · `9f7fed1` baseline assets

## [2026-01-20] - Conversion Detection & Revenue Metrics Fixes

### Fixed
- **Conversion detection logic** - Overview API now uses identical logic to Stripe metrics
  - Fixed issue where only 1 conversion was detected instead of 2
  - Replicated exact 3-check system from `getConversionsFromSupabase`:
    1. Trial event exists in timeline
    2. Any trial-related event in history
    3. Member created >1 day before annual paid (timing-based)
  - Uses `annualPaidAt` from timeline (not `annualStartDate` from plan)
  - Uses `trialStartAt` from timeline if available
- **Trial → Annual Conversion Rate** - Fixed calculation to use active trials in 30d window
  - Changed from all-time trials to trials active during last 30 days
  - Shows: "Of trials active in the last 30 days, what % converted?"
- **Removed Stripe dependency** from conversion rate calculation
  - Conversion rate now uses only Supabase data (faster, more reliable)
  - Eliminated HTTP 500 errors from accessing `stripeMetrics` before initialization
- **Revenue breakdown** - Accurately separates revenue from conversions vs direct annual signups

### Changed
- **Dashboard tiles reorganization**
  - Moved "AVG EXAM ATTEMPTS", "EXAM ATTEMPTS", "PASS RATE" to Exams tab
  - Moved "AVG MODULES OPENED", "UNIQUE MODULES", "BOOKMARKS ADDED" to Activity tab
  - Changed "ALL PLANS EXPIRING" from 60 days to 7 days
  - Increased version badge size for better readability
- **Conversion rate tooltip** - Updated to explain new calculation method

### Documentation
- Updated `ADMIN_DASHBOARD_README.md` with conversion detection details
- Updated `CHANGELOG.md` with latest fixes
- Updated `QUICK_REFERENCE.md` with recent changes

## [2026-01-16] - Admin Dashboard Enhancements & Security

### Added
- **Sortable columns** to Most Active Members table in admin dashboard
  - All 7 columns are sortable with visual indicators
  - Sort icons: `↕` (unsorted), `↑` (ascending), `↓` (descending)
  - Active sort column highlighted in orange
  - Hover effects on sortable headers
  - Supports sorting by: email, login days (30d/all-time), last login, events, modules, questions

- **Inactivity logout** feature for Academy pages
  - Automatic logout after 30 minutes of inactivity
  - Tracks user activity: clicks, mouse movement, keyboard, scroll, touch, focus
  - Resets timer on page visibility changes
  - Redirects to login with `?reason=timeout` parameter
  - Implemented in `academy-dashboard-squarespace-snippet-v1.html`

- **Member management scripts** in `scripts/` directory
  - `delete-member-by-email.js` - Delete member from Supabase by email
  - `delete-member-memberstack.js` - Delete member from Memberstack by email
  - `cleanup-orphaned-records.js` - Clean up orphaned Supabase records
  - Comprehensive error handling and safety checks
  - See [ADMIN_DASHBOARD_README.md](./ADMIN_DASHBOARD_README.md#member-management-scripts) for full documentation

### Changed
- Updated all documentation files with latest features
- Enhanced `ADMIN_DASHBOARD_README.md` with member management scripts section
- Updated `README.md` with latest features and admin tools reference
- Updated `DEPLOYMENT_SUMMARY.md` with recent changes

### Documentation
- Added comprehensive member management workflow documentation
- Updated file structure documentation to include scripts directory
- Added inactivity logout feature documentation
- Added sortable columns feature documentation

## [2025-09] - v2.2.1 Release

### Fixed
- Master Certificate download now uses Memberstack authentication
- Module Results download now includes complete `details` field
- API endpoint `/api/exams/status` now includes `details` field in response
- Grid refresh after taking exams (full page reload on backToGrid)
- Blank page issue on initial load

### Added
- Page visibility/focus listeners for auto-refresh
- Auto-save functionality after exam submission
- Grid status tracking in debug panel
- Enhanced error handling and validation
- Dashboard auto-refresh improvements

### Changed
- Debug panel hidden by default (Ctrl+Shift+D to show)

## [2025-08] - Admin Dashboard Launch

### Added
- Admin Analytics Dashboard with Next.js
- Event ingestion API endpoint (`/api/academy/event`)
- Admin API routes (KPIs, activity, modules, members, exams)
- Database migration for `academy_events` table
- Event tracking integration guide

## [2025-07] - Memberstack Integration v2.2.0

### Added
- Memberstack authentication for exams
- `module_results_ms` table for Memberstack-linked results
- Migration scripts for legacy exam results
- Memberstack API integration

### Changed
- Migrated from Supabase Auth to Memberstack authentication
- Updated all API endpoints to support Memberstack

---

## Key Features Summary

### Admin Dashboard
- Real-time analytics and KPIs
- Member activity tracking
- Module engagement metrics
- Exam performance analytics
- Sortable data tables
- Member management tools

### Security Features
- Inactivity logout (30-minute timeout)
- Memberstack authentication
- Service role key protection
- Rate limiting on event ingestion

### Member Management
- Scripts for deleting members from Supabase
- Scripts for deleting members from Memberstack
- Orphaned record cleanup utilities
- Comprehensive error handling

### Exam System
- 15 module exams
- Auto-save functionality
- PDF certificate generation
- Progress tracking
- Memberstack integration
