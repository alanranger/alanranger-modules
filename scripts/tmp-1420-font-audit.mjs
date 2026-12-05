/**
 * Q1420: list computed font-family / size / weight for visible elements on a critique page.
 * Usage: node scripts/tmp-1420-font-audit.mjs --url=https://…/tools/photo-critique/<id>?session=…
 */
import { chromium } from 'playwright';

const url = process.argv.find((a) => a.startsWith('--url='))?.slice(6);
if (!url) {
  console.error('Pass --url=…');
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForSelector('.ar-pc-root', { timeout: 30000 }).catch(() => {});

const rows = await page.evaluate(() => {
  const root = document.querySelector('.ar-pc-root') || document.body;
  const out = [];
  const walk = (el) => {
    if (!(el instanceof Element)) return;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') return;
    const text = (el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      || ['H1', 'H2', 'H3', 'H4', 'P', 'SPAN', 'A', 'LI', 'BUTTON', 'LABEL'].includes(el.tagName);
    if (text) {
      out.push({
        tag: el.tagName.toLowerCase(),
        className: String(el.className || '').slice(0, 40),
        family: st.fontFamily,
        size: st.fontSize,
        weight: st.fontWeight,
        sample: (el.textContent || '').trim().slice(0, 48)
      });
    }
    for (const c of el.children) walk(c);
  };
  walk(root);
  return out;
});

const bad = [];
for (const r of rows) {
  const fam = String(r.family || '').toLowerCase();
  const arialOk = fam.includes('arial') || fam.includes('helvetica');
  const w = Number(r.weight) || 400;
  if (!arialOk || w > 700) bad.push(r);
}

console.log(JSON.stringify({ checked: rows.length, violations: bad.length, bad: bad.slice(0, 40) }, null, 2));
await browser.close();
process.exit(bad.length ? 2 : 0);
