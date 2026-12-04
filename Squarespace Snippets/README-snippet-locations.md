# Squarespace snippet locations

Standing map of every file in `Squarespace Snippets/`.  
**Git push does not go live** — Alan must paste into Squarespace.

Updated: 2026-12-04 (Bearer changeover + exams page blocks documented).

## Exams & certification page

**URL:** https://www.alanranger.com/academy/photography-exams-certification  
**Installed as:** three page Code Blocks (not site-wide Code Injection).  
Live order verified 2026-12-04 (curl HTML; page is Memberstack-gated in-browser):

| # | Starts with | Paste file (current) | API calls? |
|---|---|---|---|
| 1 | `Exams page top header — Layout 1 v2` | `academy-exams-page-header-squarespace-snippet-v1.html` | No (HTML/CSS only) |
| 2 | `EXPORT: squarespace-exams-page-LATEST.html` / `#ar-modgrid` / AR Assessment v2.66 | **`academy-exams-page-snippet-v2-sends-bearer-token.html`** (paste) | whoami, status, save, migrate, ghost-login |
| 3 | `EXPORT squarespace-exams-cert2-LATEST.html v1.0.1` / `#ar-modgrid-c2` | **`academy-exams-page-cert2-snippet-v2-sends-bearer-token.html`** (after Foundation verified) | whoami, status, save |

**Superseded root snapshots (do not paste for new work):**  
`squarespace-exams-page-LIVE.html`, `squarespace-exams-page-LATEST.html`, `squarespace-exams-cert2-LATEST.html` — Oct 2026 repo copies; live Foundation/Cert2 differed (whoami/auth evidence path). Canonical pasteables now live under `Squarespace Snippets/academy-exams-page-*`.

## Lesson Section Loader page (bookmark / footer / open-tracking)

**Squarespace:** Pages → Section Loader - Snippets → **Online Photography Course Bookmark**  
**URL:** https://www.alanranger.com/online-photography-course-signup  
**Loader:** Will Myers `data-wm-plugin=load` `data-target=/online-photography-course-signup`  
**Runs on:** all `/blog-on-photography/` Foundation lesson pages (and open-tracking also updates counters when the same block runs on `/academy/dashboard`).

Live code-block order on that page (verified 2026-12-04):

| # | Starts with | Paste file (current) |
|---|---|---|
| 1 | `AR Academy — Module Open Tracking + Dashboard Counter` | `academy-module-open-tracking-squarespace-snippet-v1.html` |
| 2 | `AR \| BOOKMARK + BACK TO MODULES…` | **`academy-bookmark-buttons-snippet-v2-sends-bearer-token.html`** (paste next) |
| 3 | `AR \| MODULE FOOTER CTA` | **`academy-module-footer-cta-snippet-v2-sends-bearer-token.html`** (after bookmark verified) |

## All snippet files

| File | What it does | Installed at | Runs on | Live version now |
|---|---|---|---|---|
| `academy-module-open-tracking-squarespace-snippet-v1.html` | Writes module-open stats to Memberstack; updates dashboard counters | Section Loader → Online Photography Course Bookmark → **block 1 of 3** | Lessons via loader; counter UI on `/academy/dashboard` | **v1.3.1** (live; no Bearer needed) |
| `academy-bookmark-buttons-squarespace-snippet-v1.html` | Bookmark / nav / lesson progress strip (legacy) | Same page → **block 2 of 3** | Lessons via loader | **v1.3.18** live until v2 pasted |
| `academy-bookmark-buttons-snippet-v2-sends-bearer-token.html` | Same as B v1 + Bearer on whoami/progress/track-* | Same page → **block 2 of 3** | Lessons via loader | **v2.0.0** ready to paste (commit `37a2a23`+) |
| `academy-module-footer-cta-squarespace-snippet-v1.html` | End-of-lesson member/guest CTA | Same page → **block 3 of 3** | Lessons via loader | **F 1.3.3** live until v2 pasted |
| `academy-module-footer-cta-snippet-v2-sends-bearer-token.html` | Same as F v1 + Bearer on exams/progress | Same page → **block 3 of 3** | Lessons via loader | **v2.0.0** ready to paste after bookmark |
| `academy-do-next-strip-squarespace-snippet-v1.html` | Dashboard “Do these next” / Your Journey strip (legacy) | `/academy/dashboard` → Code block **1** | `/academy/dashboard` | **v1.3.76** until v2 pasted |
| `academy-do-next-strip-snippet-v2-sends-bearer-token.html` | Strip + Bearer incl. trial-status | `/academy/dashboard` → Code block **1** | `/academy/dashboard` | **v2.0.1** (paste after trial-status server deploy) |
| `academy-dashboard-squarespace-snippet-v1.html` | Academy dashboard tiles (legacy) | `/academy/dashboard` → Code block **2** | `/academy/dashboard` | **D 1.3.53** until v2 pasted |
| `academy-dashboard-snippet-v2-sends-bearer-token.html` | Dashboard + Bearer (hue Bearer-only) | `/academy/dashboard` → Code block **2** | `/academy/dashboard` | **v2** (paste if not already) |
| `academy-foundation-page-squarespace-snippet-v1.html` | Modules Map / Foundation hub (legacy) | `/academy/online-photography-course` → Code Block | That page only | **FP 1.0.60** until v2 pasted |
| `academy-foundation-page-snippet-v2-sends-bearer-token.html` | Foundation + Bearer | `/academy/online-photography-course` → Code Block | That page only | **v2** (paste if not already) |
| `academy-foundation-page-SUPERSEDED-do-not-paste-LIVE-1.0.53.html` | Old FP snapshot | — | — | **SUPERSEDED — do not paste** |
| `academy-header-elements-squarespace-snippet-v1.html` | Academy header chrome (legacy) | `/academy/dashboard` page → Code Block | Dashboard page (with S + D) | **H 1.4.38** until v2 pasted |
| `academy-header-elements-snippet-v2-sends-bearer-token.html` | Header + Bearer on member-data/track-login; logout Bearer-or-legacy | `/academy/dashboard` page → Code Block | Dashboard page (with S + D) | **H v2.0.0** ready to paste |
| `academy-login-squarespace-snippet-v1.html` | Academy login page UI | `/academy/login` page Code Block | Login page | login snippet v1 |
| `academy-login-rewind-prefill-snippet.html` | Rewind / prefill helpers on login | Login-related Code Block (see file header) | Login / rewind flows | as pasted |
| `academy-upgrade-squarespace-snippet-v1.html` | Upgrade / membership funnel | `/academy/upgrade` (or as file header) | Upgrade funnel | v1 |
| `academy-signup-source-capture-snippet-v1.html` | Signup source capture | Signup / free-course pages (see file) | Signup flows | v1 |
| `academy-questions-answers-squarespace-snippet-v1.html` | Q&A UI | Q&A page Code Block | That page | v1 |
| `photo-critique-launcher-code-block.html` | Photo critique + **admin hand-off** (`?return=` + login redirect carry) | Hidden page `/photo-critique-test` Code Block | That page | **re-paste required** (2026-12-04 13:05) |
| `academy-login-squarespace-snippet-v1.html` | Academy login + **?redirect=** back to hand-off | `/academy/login` Code Block | That page | **re-paste** for admin hand-off return (2026-12-04 13:05) |
| `academy-exams-page-header-squarespace-snippet-v1.html` | Exams page top header (Layout 1 v2) | `/academy/photography-exams-certification` → Code Block **1** | That page | Layout 1 v2 live |
| `academy-exams-page-squarespace-snippet-v1.html` | Foundation exams monolith (legacy / rollback) | Same page → Code Block **2** | That page | live **v2.66** snapshot 2026-12-04 |
| `academy-exams-page-snippet-v2-sends-bearer-token.html` | Foundation + Bearer via `getMemberCookie` first | Same page → Code Block **2** | That page | **E v2.0.0** ready to paste |
| `academy-exams-page-cert2-squarespace-snippet-v1.html` | Certificate 2 monolith (legacy / rollback) | Same page → Code Block **3** | That page | live **v1.0.1** snapshot 2026-12-04 |
| `academy-exams-page-cert2-snippet-v2-sends-bearer-token.html` | Cert2 + Bearer via `getMemberCookie` first | Same page → Code Block **3** | That page | **E2 v2.0.0** ready after Foundation |

## Paste order for Bearer lesson changeover (1145)

1. **Bookmark v2** (block 2) → verify whoami/progress Bearer on a lesson  
2. **Footer CTA v2** (block 3) → verify progress Bearer  
3. Leave **open-tracking** (block 1) on v1.3.1 (Memberstack only)
