# Squarespace snippet locations

Standing map of every file in `Squarespace Snippets/`.  
**Git push does not go live** — Alan must paste into Squarespace.

Updated: 2026-12-14 (**exams Foundation + Cert2 v2.2.0** — shuffled answers by option id; Composition v2 banks).

## v2.1.0 note (Q1240)

Live **v2 Bearer** snippets that call `alanranger-modules` APIs now send **Authorization Bearer only** — no `X-Memberstack-Id` or `?memberId=` for caller identity. If the Memberstack cookie is missing or the API returns **401**, snippets stop retrying and show:

> Your login has expired. **Log in again** to see your progress.

(link → `/academy/login?redirect=` current page URL on www.alanranger.com)

Polling pauses while logged out; **visibilitychange** resumes fetches only when a bearer token is present again.

**Paste order (Q1240):** Dashboard D first (30s poller), then Strip S, Header, Foundation, Bookmark, Footer, Exams Foundation, Exams Cert2, Q&A. Git push alone does **not** update Squarespace.

## Folder layout

- **Root** = current paste files (v2 Bearer where it exists, plus still-current singles)
- **`archive/`** = legacy v1 / superseded rollbacks — do not paste for new work

## Exams & certification page

**URL:** https://www.alanranger.com/academy/photography-exams-certification  
**Installed as:** three page Code Blocks (not site-wide Code Injection).

| # | Starts with | Paste file (current) | API calls? |
|---|---|---|---|
| 1 | `Exams page top header — Layout 1 v2` | `academy-exams-page-header-squarespace-snippet-v1.html` | No (HTML/CSS only) |
| 2 | `EXPORT: squarespace-exams-page-LATEST.html` / `#ar-modgrid` / AR Assessment | **`academy-exams-page-snippet-v2-sends-bearer-token.html`** (**v2.2.0**) | whoami, status, save, migrate, ghost-login |
| 3 | `EXPORT squarespace-exams-cert2-LATEST.html` / `#ar-modgrid-c2` | **`academy-exams-page-cert2-snippet-v2-sends-bearer-token.html`** (**v2.2.0**) | whoami, status, save |

Rollback copies: `archive/academy-exams-page-squarespace-snippet-v1.html`, `archive/academy-exams-page-cert2-squarespace-snippet-v1.html`

## Lesson Section Loader page (bookmark / footer / open-tracking)

**Squarespace:** Pages → Section Loader - Snippets → **Online Photography Course Bookmark**  
**URL:** https://www.alanranger.com/online-photography-course-signup  
**Loader:** Will Myers `data-wm-plugin=load` `data-target=/online-photography-course-signup`  
**Runs on:** all `/blog-on-photography/` Foundation lesson pages (and open-tracking also updates counters when the same block runs on `/academy/dashboard`).

| # | Starts with | Paste file (current) |
|---|---|---|
| 1 | `AR Academy — Module Open Tracking + Dashboard Counter` | `academy-module-open-tracking-squarespace-snippet-v1.html` |
| 2 | `AR \| BOOKMARK + BACK TO MODULES…` | **`academy-bookmark-buttons-snippet-v2-sends-bearer-token.html`** (**v2.1.0**) |
| 3 | `AR \| MODULE FOOTER CTA` | **`academy-module-footer-cta-snippet-v2-sends-bearer-token.html`** (**v2.1.0**) |

## Dashboard page

| # | Paste file (current) | Notes |
|---|---|---|
| Header | **`academy-header-elements-snippet-v2-sends-bearer-token.html`** (**v2.1.0**) | Bearer on member-data / track-login |
| 1 (Strip S) | **`academy-do-next-strip-snippet-v2-sends-bearer-token.html`** (**v2.4.3**) | Tile 5 pack-aware sub-text |
| 2 (Dashboard D) | **`academy-dashboard-snippet-v2-sends-bearer-token.html`** (**v2.6.1**) | Advice titled tiles; left nav grids; critiques → member page |

## All current root snippet files

| File | What it does | Installed at | Live / paste now |
|---|---|---|---|
| `academy-module-open-tracking-squarespace-snippet-v1.html` | Module-open stats + dashboard counters | Section Loader block 1 of 3 | **v1.3.1** live (no Bearer API identity) |
| `academy-bookmark-buttons-snippet-v2-sends-bearer-token.html` | Bookmark / nav / lesson progress | Section Loader block 2 of 3 | **v2.1.0** paste |
| `academy-module-footer-cta-snippet-v2-sends-bearer-token.html` | End-of-lesson CTA | Section Loader block 3 of 3 | **v2.1.0** paste |
| `academy-do-next-strip-snippet-v2-sends-bearer-token.html` | Do-next / Journey strip | `/academy/dashboard` block 1 | **v2.4.3** paste (pack-aware tile 5 sub-text) |
| `academy-dashboard-snippet-v2-sends-bearer-token.html` | Dashboard tiles | `/academy/dashboard` block 2 | **v2.6.1** paste (Advice titled tiles; left nav grids; critiques → member page) |
| `academy-foundation-page-snippet-v2-sends-bearer-token.html` | Modules Map / Foundation hub | `/academy/online-photography-course` | **v2.1.1** paste |
| `academy-header-elements-snippet-v2-sends-bearer-token.html` | Academy header chrome | `/academy/dashboard` page Code Block | **v2.1.0** paste |
| `academy-login-squarespace-snippet-v1.html` | Academy login + `?redirect=` | `/academy/login` | **v5** paste (allows `/photo-critique-review`) |
| `academy-login-rewind-prefill-snippet.html` | Rewind / prefill helpers | Login-related block | as pasted |
| `academy-upgrade-squarespace-snippet-v1.html` | Upgrade funnel | `/academy/upgrade` | v1 |
| `academy-signup-source-capture-snippet-v1.html` | Signup source capture | Signup pages | v1 |
| `academy-questions-answers-squarespace-snippet-v1.html` | Q&A UI | Q&A page | **v1.1.0** paste |
| `photo-critique-launcher-code-block.html` | Photo critique launcher | `/academy/photo-critique-review` | **v1.3.0** paste (member wording) |
| `photo-critique-online-buy-buttons.html` | Pack buy buttons (signed-out → `/academy/login`; first-touch `src`) | `/photo-critique-online` **bottom Code Block** | **v1.2.0** paste (replace existing) |
| `academy-exams-page-header-squarespace-snippet-v1.html` | Exams top header | Exams page block 1 | live |
| `academy-exams-page-snippet-v2-sends-bearer-token.html` | Foundation exams + Bearer | Exams page block 2 | **v2.2.0** paste (shuffle by option id) |
| `academy-exams-page-cert2-snippet-v2-sends-bearer-token.html` | Cert2 exams + Bearer | Exams page block 3 | **v2.2.0** paste (v2 banks + shuffle + versioned View results) |

## Archive (rollback only)

See `archive/README.md`. Paths look like:

`Squarespace Snippets/archive/academy-dashboard-squarespace-snippet-v1.html`