#!/usr/bin/env node
/**
 * Local Playwright harness for the dashboard "Your Journey – Coached" strip.
 *
 * Loads a saved anonymous copy of the live /academy/dashboard HTML, stubs Memberstack
 * with a fake trial member, mocks every alanranger-modules API, and blocks all non-GET
 * and analytics requests — no real member data, no writes anywhere.
 *
 *   node scripts/journey-clipping-harness.mjs --variant=before|live|after-s|after-sd|after [--only=<viewport id>] [--dir=<outputs dir with live-dashboard-anon.html>] [--debug]
 *
 * before = live page as saved; after-s = repo strip (S) block only; after-sd = S + the D edit with the
 * live header (H) untouched; after = S + the D / H edits recorded in
 * outputs/journey-clipping-2026-11-13/patches-after.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createRequire } from "node:module";
const { DASHBOARD_URL: DASH_URL } = createRequire(import.meta.url)("../lib/site-urls.js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARG_DIR = (process.argv.find((a) => a.startsWith("--dir=")) || "").slice("--dir=".length);
const OUT_DIR = ARG_DIR ? path.resolve(ROOT, ARG_DIR) : path.join(ROOT, "outputs", "journey-clipping-2026-11-13");
const LIVE_HTML = path.join(OUT_DIR, "live-dashboard-anon.html");
const STRIP_FILE = path.join(ROOT, "Squarespace Snippets", "academy-do-next-strip-snippet-v2-sends-bearer-token.html");
const API_HOST = "alanranger-modules.vercel.app";
const FAKE_ID = "mem_harness_fake_000";
const BLOCK_HOSTS = /google-analytics|googletagmanager|doubleclick|facebook|clarity\.ms|hotjar|alan-chat-proxy|\/api\/census|\/api\/1\/performance|sqs-analytics/i;

const VIEWPORTS = [
  { id: "1280x720@100", w: 1280, h: 720, dsf: 1 },
  { id: "1366x768@100", w: 1366, h: 768, dsf: 1 },
  { id: "1440x900@100", w: 1440, h: 900, dsf: 1 },
  { id: "1536x864@100", w: 1536, h: 864, dsf: 1 },
  { id: "1920x1080@100", w: 1920, h: 1080, dsf: 1 },
  { id: "1280x720@125", w: 1024, h: 576, dsf: 1.25 },
  { id: "1366x768@125", w: 1093, h: 614, dsf: 1.25 },
  { id: "1440x900@125", w: 1152, h: 720, dsf: 1.25 },
  { id: "1536x864@125", w: 1229, h: 691, dsf: 1.25 },
  { id: "1920x1080@125", w: 1536, h: 864, dsf: 1.25 },
  { id: "1280x720@150", w: 853, h: 480, dsf: 1.5 },
  { id: "1366x768@150", w: 911, h: 512, dsf: 1.5 },
  { id: "1536x864@150", w: 1024, h: 576, dsf: 1.5 },
  { id: "1920x1080@150", w: 1280, h: 720, dsf: 1.5 },
  { id: "tablet-landscape-1024x768", w: 1024, h: 768, dsf: 2, mobile: true },
  { id: "tablet-portrait-768x1024", w: 768, h: 1024, dsf: 2, mobile: true },
  { id: "phone-390x844", w: 390, h: 844, dsf: 3, mobile: true },
  { id: "phone-360x740", w: 360, h: 740, dsf: 3, mobile: true },
];

function parseArgs() {
  const out = { variant: "before", only: null };
  for (const a of process.argv.slice(2)) {
    const [k, v] = a.replace(/^--/, "").split("=");
    if (k === "variant") out.variant = v;
    if (k === "only") out.only = v;
  }
  return out;
}

function stripSegment(html, isRepoFile) {
  const start = html.indexOf('<style id="ar-do-next-strip-style">');
  if (start < 0) throw new Error("strip style tag not found");
  const end = isRepoFile
    ? html.lastIndexOf("</script>") + "</script>".length
    : html.indexOf("</script>", html.indexOf("window.__arDoNextStripInit")) + "</script>".length;
  return { start, end, text: html.slice(start, end) };
}

/* Applies a recorded repo edit (D / H) to the saved live HTML; tolerates CRLF vs LF, fails loudly otherwise. */
function applyPatch(html, p) {
  const tries = [[p.old, p.new], [p.old.replace(/\r\n/g, "\n"), p.new.replace(/\r\n/g, "\n")]];
  for (const [o, n] of tries) {
    if (html.split(o).length - 1 === 1) return html.replace(o, () => n);
  }
  throw new Error(`patch ${p.component} "${p.label}" did not match the live HTML exactly once`);
}

/*
 * before   = live page as saved
 * after-s  = live page with only the strip (S) block swapped for the repo snippet
 * after    = after-s + the dashboard (D) and header (H) edits from patches-after.json
 */
function buildHtml(variant) {
  const live = fs.readFileSync(LIVE_HTML, "utf8");
  if (variant === "before" || variant === "live") return live;
  const liveSeg = stripSegment(live, false);
  const repoSeg = stripSegment(fs.readFileSync(STRIP_FILE, "utf8"), true);
  let html = live.slice(0, liveSeg.start) + repoSeg.text + live.slice(liveSeg.end);
  if (variant === "after-s") return html;
  const patches = JSON.parse(fs.readFileSync(path.join(OUT_DIR, "patches-after.json"), "utf8"));
  const keep = variant === "after-sd" ? (p) => p.component === "D" : () => true;
  for (const p of patches.filter(keep)) html = applyPatch(html, p);
  return html;
}

const MEMBERSTACK_STUB = `(function () {
  var opened = {};
  ["/blog-on-photography/what-is-exposure-in-photography",
   "/blog-on-photography/what-is-aperture-in-photography",
   "/blog-on-photography/what-is-shutter-speed",
   "/blog-on-photography/what-is-iso-in-photography"].forEach(function (p) {
    opened[p] = { at: new Date().toISOString(), count: 1 };
  });
  var json = { arAcademy: { modules: { opened: opened } } };
  var member = {
    id: "${FAKE_ID}",
    auth: { email: "harness@example.invalid" },
    customFields: { "first-name": "Test", "last-name": "Member" },
    planConnections: [{ id: "pc_fake", planId: "pln_fake_trial", status: "TRIALING", type: "SUBSCRIPTION" }],
    metaData: {},
    createdAt: new Date(Date.now() - 86400000).toISOString()
  };
  function ok(v) { return Promise.resolve(v); }
  window.$memberstackDom = {
    getCurrentMember: function () { return ok({ data: member }); },
    getMemberJSON: function () { return ok({ data: json }); },
    updateMemberJSON: function () { return ok({ data: json }); },
    getMemberCookie: function () { return "fake"; },
    logout: function () { return ok({}); },
    onAuthChange: function () { return { unsubscribe: function () {} }; },
    launchStripeCustomerPortal: function () { return ok({}); },
    purchasePlansWithCheckout: function () { return ok({}); },
    openModal: function () { return ok({}); },
    hideModal: function () {}
  };
  window.$memberstackReady = true;
  document.dispatchEvent(new Event("memberstack.ready"));
})();`;

function mockApi(pathname) {
  const now = new Date().toISOString();
  if (pathname.includes("/trial-status")) return { state: "trial", isExpiredTrial: false, daysLeft: 14 };
  if (pathname.includes("/exams/whoami")) return { memberstack_id: FAKE_ID };
  if (pathname.includes("/exams/progress")) {
    return { tracks: { foundation: { modules: [{ moduleId: "module-01-exposure", status: "passed" }] } } };
  }
  if (pathname.includes("/engagement-summary")) {
    return {
      isTrial: true, hasConverted: false, daysLeftInTrial: 14, distinctActiveDaysFirst14d: 1,
      lastActivityAt: now, appliedLearningOpened: 0, practicePacksOpened: 0,
      pdfAssignmentsOpened: 0, distinctActiveMonthsAllTime: 1,
    };
  }
  return {};
}

function routeHandler(html, stats) {
  return async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.href.startsWith(DASH_URL) && req.resourceType() === "document") {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
    }
    if (url.hostname === "static.memberstack.com") {
      return route.fulfill({ status: 200, contentType: "application/javascript", body: MEMBERSTACK_STUB });
    }
    if (url.hostname === API_HOST) {
      if (req.method() !== "GET") stats.blockedWrites += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockApi(url.pathname)) });
    }
    if (req.method() !== "GET" || BLOCK_HOSTS.test(url.href)) {
      stats.blockedOther += 1;
      return route.abort();
    }
    return route.continue();
  };
}

/* Runs in the page: geometry + overflow assertions for the journey strip. */
function measureInPage() {
  const tol = 1;
  const r = (el) => el.getBoundingClientRect();
  const iw = window.innerWidth;
  const viewW = document.documentElement.clientWidth;
  const strip = document.getElementById("ar-do-next-strip");
  const stripInner = strip && strip.querySelector(".ar-do-next-strip__inner");
  const card = strip && strip.querySelector(".ar-do-next-strip__card");
  const dashInner = document.querySelector(".ar-academy-dashboard__inner");
  if (!strip || !card) return { error: "strip/card missing" };
  const stripR = r(strip);
  const cardR = r(card);
  const boundRight = Math.min(stripR.right, cardR.right, viewW);
  const boundLeft = Math.max(stripR.left, cardR.left, 0);
  const outside = (el) => {
    const b = r(el);
    return b.width > 0 && (b.right > boundRight + tol || b.left < boundLeft - tol);
  };
  const textOverflow = (el) => el.scrollWidth > el.clientWidth + tol;
  const badges = [...strip.querySelectorAll(".ar-do-next-badge")];
  const tiles = [...strip.querySelectorAll(".ar-do-next-tile")];
  const nodes = [...strip.querySelectorAll(".ar-do-next-milestone-node")];
  const textEls = [...strip.querySelectorAll(".ar-do-next-badge__label, .ar-do-next-badge__sublabel, .ar-do-next-tile__eyebrow, .ar-do-next-tile__action, .ar-do-next-tile__why, .ar-do-next-strip__status")];
  const clippedBadges = badges.filter(outside).map((b) => (b.querySelector(".ar-do-next-badge__label") || b).textContent.trim());
  const clippedTiles = tiles.filter(outside).map((t) => (t.querySelector(".ar-do-next-tile__eyebrow") || t).textContent.trim());
  const clippedNodes = nodes.filter(outside).length;
  const overflowingText = textEls.filter(textOverflow).map((e) => e.className.split(" ")[0] + ":" + e.textContent.trim().slice(0, 30));
  const strayDescendants = [...card.querySelectorAll("*")].filter(outside).map((e) => String(e.className.baseVal ?? e.className).split(" ")[0] || e.tagName.toLowerCase());
  const actions = tiles.map((t) => {
    const b = r(t);
    const cx = Math.min(Math.max(b.left + b.width / 2, 0), iw - 1);
    const visibleHit = b.right <= boundRight + tol;
    return {
      label: (t.querySelector(".ar-do-next-tile__eyebrow") || t).textContent.trim(),
      tag: t.tagName.toLowerCase(),
      href: t.tagName === "A" ? t.getAttribute("href") : null,
      fullyVisible: visibleHit,
      centerX: Math.round(cx),
    };
  });
  const dashR = dashInner ? r(dashInner) : null;
  const innerR = stripInner ? r(stripInner) : null;
  return {
    innerWidth: iw,
    clientWidth: viewW,
    scrollWidth: document.documentElement.scrollWidth,
    noDocOverflow: document.documentElement.scrollWidth <= iw,
    stripScrollOverflow: strip.scrollWidth - strip.clientWidth,
    cardScrollOverflow: card.scrollWidth - card.clientWidth,
    strip: { left: Math.round(stripR.left), right: Math.round(stripR.right) },
    card: { left: Math.round(cardR.left), right: Math.round(cardR.right) },
    stripInner: innerR ? { left: Math.round(innerR.left), right: Math.round(innerR.right), inlineMarginLeft: stripInner.style.marginLeft || "" } : null,
    dashInner: dashR ? { left: Math.round(dashR.left), right: Math.round(dashR.right) } : null,
    alignDeltaLeft: dashR && innerR ? Math.round(innerR.left - dashR.left) : null,
    alignDeltaRight: dashR && innerR ? Math.round(innerR.right - dashR.right) : null,
    badgeCount: badges.length,
    tileCount: tiles.length,
    clippedBadges, clippedTiles, clippedNodes, overflowingText, actions,
    strayCount: strayDescendants.length,
    strayDescendants: [...new Set(strayDescendants)].slice(0, 8),
  };
}

/* Runs in the page: dashboard content below vs the visible viewport, and the strip card vs that content. */
function measureDashInPage() {
  const viewW = document.documentElement.clientWidth;
  const strip = document.getElementById("ar-do-next-strip");
  const card = document.querySelector("#ar-do-next-strip .ar-do-next-strip__card");
  const main = document.querySelector(".ar-academy-dashboard__main");
  if (!strip || !card || !main) return { stripVersion: "(missing)", dashMain: null, dashMainOverflowRight: null, cardVsDashLeft: null, cardVsDashRight: null };
  const cardR = card.getBoundingClientRect();
  const mainR = main.getBoundingClientRect();
  const visLeft = Math.max(mainR.left, 0);
  const visRight = Math.min(mainR.right, viewW);
  const stamp = document.getElementById("ar-academy-header-snippet-version");
  return {
    headerStamp: stamp ? stamp.textContent.trim() : "(none)",
    stripVersion: strip.getAttribute("data-ar-strip-version") || "(none)",
    dashMain: { left: Math.round(mainR.left), right: Math.round(mainR.right) },
    dashMainOverflowRight: Math.round(mainR.right - viewW),
    cardVsDashLeft: Math.round(cardR.left - visLeft),
    cardVsDashRight: Math.round(cardR.right - visRight),
  };
}

/* Runs in the page (--debug): box chain from each block up to <body>. */
function ancestorChains() {
  const chain = (el) => {
    const out = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const b = n.getBoundingClientRect();
      const cs = getComputedStyle(n);
      const name = n.tagName.toLowerCase() + (n.id ? "#" + n.id : "") + (n.className && typeof n.className === "string" ? "." + n.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
      out.push(`${name} [${Math.round(b.left)}..${Math.round(b.right)}] w=${cs.width} ml=${cs.marginLeft} pl=${cs.paddingLeft} ov=${cs.overflowX} pos=${cs.position}`);
    }
    return out;
  };
  const main = document.querySelector(".ar-academy-dashboard__main");
  const kids = main ? [...main.children].slice(0, 6).map((k) => {
    const b = k.getBoundingClientRect();
    return `${k.className.toString().split(" ")[0]} [${Math.round(b.left)}..${Math.round(b.right)}]`;
  }) : [];
  return {
    clientWidth: document.documentElement.clientWidth,
    htmlOverflowX: getComputedStyle(document.documentElement).overflowX,
    bodyOverflowX: getComputedStyle(document.body).overflowX,
    strip: chain(document.querySelector("#ar-do-next-strip .ar-do-next-strip__inner")),
    dash: chain(document.querySelector(".ar-academy-dashboard__inner")),
    dashMainChildren: kids,
  };
}

function verdict(m) {
  if (m.error) return { pass: false, reasons: [m.error] };
  const reasons = [...overflowReasons(m), ...structureReasons(m)];
  return { pass: reasons.length === 0, reasons };
}

function overflowReasons(m) {
  const reasons = [];
  if (!m.noDocOverflow) reasons.push(`doc scrollWidth ${m.scrollWidth} > ${m.innerWidth}`);
  if (m.stripScrollOverflow > 1) reasons.push(`strip hides ${m.stripScrollOverflow}px`);
  if (m.clippedBadges.length) reasons.push(`clipped badges: ${m.clippedBadges.join(", ")}`);
  if (m.clippedTiles.length) reasons.push(`clipped cards: ${m.clippedTiles.join(", ")}`);
  if (m.clippedNodes) reasons.push(`${m.clippedNodes} track nodes clipped`);
  if (m.overflowingText.length) reasons.push(`text overflow: ${m.overflowingText.join(" | ")}`);
  if (m.strayCount) reasons.push(`${m.strayCount} card elements past edge (${m.strayDescendants.join(", ")})`);
  return reasons;
}

function structureReasons(m) {
  const reasons = [];
  if (m.badgeCount !== 6) reasons.push(`badges=${m.badgeCount}`);
  if (m.tileCount !== 4) reasons.push(`cards=${m.tileCount}`);
  if (m.actions.some((a) => a.tag === "a" && !a.href)) reasons.push("card link missing href");
  const off = Math.max(Math.abs(m.cardVsDashLeft ?? 0), Math.abs(m.cardVsDashRight ?? 0));
  if (off > 1) reasons.push(`card not aligned with dashboard content below (L ${m.cardVsDashLeft}px, R ${m.cardVsDashRight}px)`);
  return reasons;
}

/* Separate from the strip verdict: does the dashboard content below fit the visible viewport? */
function dashVerdict(m) {
  return m.dashMainOverflowRight === null || m.dashMainOverflowRight <= 1;
}

async function checkHandlers(page) {
  return page.evaluate(() => {
    const strip = document.getElementById("ar-do-next-strip");
    const tiles = [...strip.querySelectorAll(".ar-do-next-tile")];
    const results = [];
    for (const t of tiles.filter((x) => x.tagName === "A")) {
      let navigated = null;
      const stop = (ev) => { navigated = t.getAttribute("href"); ev.preventDefault(); };
      t.addEventListener("click", stop, { once: true });
      t.click();
      results.push({ label: t.querySelector(".ar-do-next-tile__eyebrow").textContent.trim(), clickReached: navigated !== null });
    }
    const goal = strip.querySelector(".ar-do-next-tile--goal-checklist");
    const toggle = document.getElementById("ar-do-next-journey-toggle");
    return { links: results, goalCardPresent: !!goal, toggleWired: !!toggle };
  });
}

/*
 * Real hit-test: each card is scrolled to just below the fixed Academy header and must receive the
 * pointer in the middle of its visible part (centring it would put it under the header on short viewports).
 */
async function checkHitTargets(page) {
  return page.evaluate(async () => {
    const tiles = [...document.querySelectorAll("#ar-do-next-strip .ar-do-next-tile")];
    const header = document.getElementById("ar-academy-header-container");
    const out = [];
    for (const t of tiles) {
      const headerBottom = header ? Math.max(header.getBoundingClientRect().bottom, 0) : 0;
      window.scrollTo({ top: window.scrollY + t.getBoundingClientRect().top - headerBottom - 8, behavior: "instant" });
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const b = t.getBoundingClientRect();
      const visibleBottom = Math.min(b.bottom, window.innerHeight);
      const hit = document.elementFromPoint(b.left + b.width / 2, (b.top + visibleBottom) / 2);
      const hitDesc = hit ? `${hit.tagName.toLowerCase()}${hit.id ? "#" + hit.id : ""}.${String(hit.className.baseVal ?? hit.className).split(" ")[0]}` : "null";
      out.push({ label: (t.querySelector(".ar-do-next-tile__eyebrow") || t).textContent.trim(), hit: !!hit && t.contains(hit), hitDesc, top: Math.round(b.top), headerBottom: Math.round(headerBottom), viewportH: window.innerHeight });
    }
    window.scrollTo(0, 0);
    return out;
  });
}

async function runViewport(browser, html, vp, variant, stats) {
  const context = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    deviceScaleFactor: vp.dsf,
    isMobile: !!vp.mobile,
    hasTouch: !!vp.mobile,
  });
  const page = await context.newPage();
  await page.route("**/*", routeHandler(html, stats));
  await page.goto(DASH_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("#ar-do-next-tiles .ar-do-next-tile", { timeout: 30000 }).catch(() => null);
  await page.waitForTimeout(1500);
  if (process.argv.includes("--debug")) console.log(JSON.stringify(await page.evaluate(ancestorChains), null, 1));
  const m = { ...(await page.evaluate(measureInPage)), ...(await page.evaluate(measureDashInPage)) };
  const handlers = await checkHandlers(page).catch((e) => ({ error: String(e) }));
  const hits = await checkHitTargets(page).catch((e) => [{ label: String(e), hit: false }]);
  const dir = path.join(OUT_DIR, variant);
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(dir, `${vp.id}-viewport.png`) });
  await screenshotStrip(page, path.join(dir, `${vp.id}-strip.png`));
  await page.evaluate(scrollJourneyUnderHeader);
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(dir, `${vp.id}-journey-in-view.png`) });
  await context.close();
  const v = verdict(m);
  if (hits.some((h) => !h.hit)) v.reasons.push(`card not clickable: ${hits.filter((h) => !h.hit).map((h) => h.label).join(", ")}`);
  if (handlers.error || handlers.links.some((l) => !l.clickReached)) v.reasons.push("card link click not reached");
  v.pass = v.reasons.length === 0;
  return { viewport: vp.id, css: `${vp.w}x${vp.h}`, ...v, dashBelowFits: dashVerdict(m), handlers, hits, metrics: m };
}

/* Runs in the page: scroll so the journey card sits just below the fixed Academy header (what a member sees). */
function scrollJourneyUnderHeader() {
  const card = document.querySelector("#ar-do-next-strip .ar-do-next-strip__card");
  const header = document.getElementById("ar-academy-header-container");
  if (!card) return;
  const headerH = header ? header.getBoundingClientRect().height : 0;
  window.scrollTo({ top: window.scrollY + card.getBoundingClientRect().top - headerH - 8, behavior: "instant" });
}

/* Strip element shot with the fixed Academy header hidden (it would otherwise overlay the scrolled strip). */
async function screenshotStrip(page, file) {
  const strip = await page.$("#ar-do-next-strip");
  if (!strip) return;
  await page.evaluate(() => {
    const h = document.getElementById("ar-academy-header-container");
    if (h) h.style.visibility = "hidden";
  });
  await strip.screenshot({ path: file }).catch(() => null);
  await page.evaluate(() => {
    const h = document.getElementById("ar-academy-header-container");
    if (h) h.style.visibility = "";
  });
}

async function main() {
  const args = parseArgs();
  const html = buildHtml(args.variant);
  const stats = { blockedWrites: 0, blockedOther: 0 };
  // Real (non-overlay) scrollbars, like Chrome on Windows.
  const browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  const results = [];
  const list = args.only ? VIEWPORTS.filter((v) => v.id === args.only) : VIEWPORTS;
  for (const vp of list) {
    const res = await runViewport(browser, html, vp, args.variant, stats);
    results.push(res);
    const m = res.metrics;
    const tag = `${String(m.headerStamp || "(none)").split(" · ")[0]} S=${m.stripVersion} doc ${m.scrollWidth}/${m.innerWidth} dashBelow ${res.dashBelowFits ? "fits" : `+${m.dashMainOverflowRight}px`}`;
    console.log(`${args.variant} ${vp.id.padEnd(28)} ${res.pass ? "PASS" : "FAIL"} [${tag}] ${res.reasons.join("; ")}`);
  }
  await browser.close();
  const outFile = path.join(OUT_DIR, `results-${args.variant}.json`);
  fs.writeFileSync(outFile, JSON.stringify({ variant: args.variant, stats, results }, null, 2));
  console.log(`blocked API writes (mocked locally): ${stats.blockedWrites}; other blocked requests: ${stats.blockedOther}`);
  console.log(`results -> ${path.relative(ROOT, outFile)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
