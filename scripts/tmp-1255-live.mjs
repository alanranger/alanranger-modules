/**
 * Q1255 — remark typing + leader lines + larger card; throwaway then wipe.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const { buildMarkers, FAN_PX } = require('../lib/photo-critique/markers.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://alanranger-modules.vercel.app';
const OUT = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1255-marker-typing-leaders';
const MEMBER_ID = 'mem_cmlawp8jq09ka0sqe90ya793t';
const PIER = {
  1: null,
  2: null,
  3: null,
  4: 'f15f10b9-8d44-44c5-8dff-3da78445fb22'
};
fs.mkdirSync(OUT, { recursive: true });

const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.smoke.tmp'), 'utf8').split(/\n/)) {
  const i = line.indexOf('=');
  if (i < 0) continue;
  let k = line.slice(0, i).trim();
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[k] = v;
}
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const adminToken = fs.readFileSync(path.join(root, '.tmp-smoke-token.txt'), 'utf8').trim();
const NOTE = 'The beam leads into the frame, not out of it.\nDisagree.';

async function wipeCritique(id) {
  const { data: images } = await sb.from('critique_images').select('bucket, storage_path').eq('critique_id', id);
  for (const img of images || []) {
    if (!img?.storage_path?.startsWith(`${id}/`)) continue;
    await sb.storage.from(img.bucket).remove([img.storage_path]);
  }
  await sb.from('critique_reviews').delete().eq('critique_id', id);
  await sb.from('critique_images').delete().eq('critique_id', id);
  await sb.from('critiques').delete().eq('id', id);
}

async function pierIds() {
  const { data } = await sb.from('critiques')
    .select('id, batch_label, upload_filename')
    .eq('member_id', MEMBER_ID)
    .order('created_at', { ascending: true });
  const map = {};
  for (const r of data || []) {
    const lab = String(r.batch_label || r.upload_filename || '');
    const m = lab.match(/pier-final-(\d)/i) || lab.match(/final-(\d)/i);
    if (m) map[Number(m[1])] = r.id;
  }
  if (!map[4]) map[4] = PIER[4];
  return map;
}

async function typeDisagree(scope, markerSel, page) {
  const mk = scope.locator(markerSel).first();
  await mk.waitFor({ timeout: 30000 });
  const alreadyOpen = await scope.locator('.ar-pz-mk.open').count();
  if (!alreadyOpen) await mk.click();
  await scope.locator('.ar-pz-mk.open').waitFor({ timeout: 10000 });
  await scope.locator('.ar-pz-mk.open button.dg').click({ timeout: 10000 });
  const ta = scope.locator('.ar-pz-mk.open textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.click();
  await ta.fill('');
  await ta.pressSequentially(NOTE, { delay: 15 });
  const typed = await ta.inputValue();
  await scope.locator('.ar-pz-mk.open button.sv').click();
  await page.waitForTimeout(1200);
  return typed;
}

async function main() {
  const unitSame = buildMarkers({
    step2: { points: [{ label: 'A', text: 'one', status: 'warn', where: { x: 74, y: 54 } }] },
    technique_lines: [{ status: 'warn', text: 'two', where: { x: 74, y: 54 } }]
  });
  const fanOk = unitSame.markers.length === 2
    && unitSame.markers.every((m) => Math.abs(Math.hypot(m.dx, m.dy) - FAN_PX) < 0.01)
    && unitSame.markers[0].ox === unitSame.markers[1].ox;

  const ids = await pierIds();
  const pierBefore = {};
  for (const n of [1, 2, 3, 4]) {
    if (!ids[n]) continue;
    const { data } = await sb.from('critique_reviews')
      .select('verdict, finding_marks, annotations, is_worked_example')
      .eq('critique_id', ids[n]).maybeSingle();
    pierBefore[n] = data;
  }

  const donorId = ids[4] || PIER[4];
  const { data: donor } = await sb.from('critiques').select('*').eq('id', donorId).single();
  // Force two markers on same where for leader-line check
  const critique = JSON.parse(JSON.stringify(donor.critique));
  if (critique.step2?.points) {
    const warn = critique.step2.points.find((p) => p.status === 'warn') || critique.step2.points[0];
    if (warn) warn.where = { x: 74, y: 54 };
  }
  if (Array.isArray(critique.technique_lines)) {
    const tw = critique.technique_lines.find((l) => l.status === 'warn') || critique.technique_lines[0];
    if (tw) {
      tw.status = 'warn';
      tw.where = { x: 74, y: 54 };
    }
  }

  const { data: row, error } = await sb.from('critiques').insert({
    member_id: MEMBER_ID,
    source: 'test_batch',
    batch_label: 'q1255-throwaway',
    status: 'complete',
    route: 'A',
    intention: donor.intention,
    intention_source: 'own_upload',
    genre: 'Landscape',
    edited: true,
    critique,
    cost_pence: 0,
    upload_filename: 'q1255-throwaway.jpg',
    source_width: donor.source_width,
    source_height: donor.source_height
  }).select('id').single();
  if (error) throw error;
  const critiqueId = row.id;

  const { data: imgs } = await sb.from('critique_images').select('*').eq('critique_id', donorId);
  for (const img of imgs || []) {
    if (!['working', 'thumb', 'display'].includes(img.kind)) continue;
    const dl = await sb.storage.from(img.bucket).download(img.storage_path);
    if (dl.error) throw new Error(dl.error.message);
    const buf = Buffer.from(await dl.data.arrayBuffer());
    const storage_path = `${critiqueId}/${img.kind}.jpg`;
    await sb.storage.from(img.bucket).upload(storage_path, buf, { contentType: 'image/jpeg', upsert: true });
    await sb.from('critique_images').insert({ critique_id: critiqueId, kind: img.kind, bucket: img.bucket, storage_path });
  }

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript((a) => {
    sessionStorage.setItem('ar_admin_session', a);
    localStorage.setItem('ar_admin_session_ls', a);
    sessionStorage.setItem('ar_critique_session', a);
    localStorage.setItem('ar_critique_session_ls', a);
  }, adminToken);

  const page = await ctx.newPage();
  await page.goto(`${BASE}/academy/admin/critiques/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const frame = page.frameLocator('iframe[title="Member critique view"]');
  await frame.locator('.ar-pz-mk').first().waitFor({ timeout: 90000 });

  const leaders = await frame.locator('.ar-pz-leader').count();
  const dots = await frame.locator('.ar-pz-dot').count();
  await frame.locator('.ar-pz-mk').first().click();
  const tipBox = await frame.locator('.ar-pz-mk.open .ar-pz-tip').boundingBox();
  const tipFont = await frame.locator('.ar-pz-mk.open .ar-pz-tip').evaluate((el) => getComputedStyle(el).fontSize);
  await page.screenshot({ path: path.join(OUT, 'leaders-and-card-1920.png') });

  const typedPhoto = await typeDisagree(frame, '.ar-pz-mk', page);
  const { data: afterPhoto } = await sb.from('critique_reviews')
    .select('finding_marks')
    .eq('critique_id', critiqueId).maybeSingle();
  const notePhoto = (afterPhoto?.finding_marks || []).find((m) => m.mark === 'wrong')?.note
    || (afterPhoto?.finding_marks || []).find((m) => m.mark === 'wrong')?.correction
    || '';

  // Zoom view typing
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await frame.locator('button:has-text("Zoom")').click({ force: true });
  await page.waitForTimeout(500);
  const lb = frame.locator('.ar-pz-lb.open');
  await lb.waitFor({ timeout: 15000 });
  const typedZoom = await typeDisagree(frame, '.ar-pz-lb.open .ar-pz-mk', page);
  const { data: afterZoom } = await sb.from('critique_reviews')
    .select('finding_marks')
    .eq('critique_id', critiqueId).single();
  const noteZoom = (afterZoom?.finding_marks || []).find((m) => m.mark === 'wrong')?.note
    || (afterZoom?.finding_marks || []).find((m) => m.mark === 'wrong')?.correction
    || '';

  // Measure marker distance to dots at 100% / after zoom buttons
  const distFit = await frame.evaluate(() => {
    const dots = [...document.querySelectorAll('.ar-pz-lb.open .ar-pz-dot')];
    const mks = [...document.querySelectorAll('.ar-pz-lb.open .ar-pz-mk')];
    if (!dots.length || mks.length < 2) return null;
    const dr = dots[0].getBoundingClientRect();
    const dc = { x: dr.left + dr.width / 2, y: dr.top + dr.height / 2 };
    return mks.slice(0, 2).map((mk) => {
      const r = mk.getBoundingClientRect();
      return Math.hypot((r.left + r.width / 2) - dc.x, (r.top + r.height / 2) - dc.y);
    });
  });
  await frame.locator('.ar-pz-lb.open button:has-text("+")').click().catch(() => {});
  await frame.locator('.ar-pz-lb.open button:has-text("+")').click().catch(() => {});
  await page.waitForTimeout(300);
  const distZoomed = await frame.evaluate(() => {
    const dots = [...document.querySelectorAll('.ar-pz-lb.open .ar-pz-dot')];
    const mks = [...document.querySelectorAll('.ar-pz-lb.open .ar-pz-mk')];
    if (!dots.length || mks.length < 2) return null;
    const dr = dots[0].getBoundingClientRect();
    const dc = { x: dr.left + dr.width / 2, y: dr.top + dr.height / 2 };
    return mks.slice(0, 2).map((mk) => {
      const r = mk.getBoundingClientRect();
      return Math.hypot((r.left + r.width / 2) - dc.x, (r.top + r.height / 2) - dc.y);
    });
  });
  await page.screenshot({ path: path.join(OUT, 'leaders-zoomed.png') });

  // Mobile card
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/academy/admin/critiques/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const frameM = page.frameLocator('iframe[title="Member critique view"]');
  await frameM.locator('.ar-pz-mk').first().waitFor({ timeout: 90000 });
  await frameM.locator('.ar-pz-mk').first().click();
  const mobile = await frameM.locator('.ar-pz-mk.open .ar-pz-tip').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, left: r.left, right: r.right, scrollWidth: document.documentElement.scrollWidth };
  });
  await page.screenshot({ path: path.join(OUT, 'card-390.png') });

  await browser.close();

  const pierAfter = {};
  for (const n of [1, 2, 3, 4]) {
    if (!ids[n]) continue;
    const { data } = await sb.from('critique_reviews')
      .select('verdict, finding_marks, annotations, is_worked_example')
      .eq('critique_id', ids[n]).maybeSingle();
    pierAfter[n] = data;
  }

  await wipeCritique(critiqueId);

  const report = {
    cause: 'MarkerNode onKeyDown treated Space/Enter from the bubbled textarea as toggle-open, closing the card after the first space.',
    fan_unit_ok: fanOk,
    leaders,
    dots,
    tip_width_1920: tipBox?.width || null,
    tip_font: tipFont,
    typed_photo: typedPhoto,
    note_photo: notePhoto,
    typed_zoom: typedZoom,
    note_zoom: noteZoom,
    dist_fit: distFit,
    dist_zoomed: distZoomed,
    mobile,
    pier_before: Object.fromEntries(Object.entries(pierBefore).map(([k, v]) => [k, {
      verdict: v?.verdict,
      marks: (v?.finding_marks || []).length,
      circles: (v?.annotations || []).length,
      worked: !!v?.is_worked_example
    }])),
    pier_after: Object.fromEntries(Object.entries(pierAfter).map(([k, v]) => [k, {
      verdict: v?.verdict,
      marks: (v?.finding_marks || []).length,
      circles: (v?.annotations || []).length,
      worked: !!v?.is_worked_example
    }])),
    ok: false
  };

  const pierUntouched = JSON.stringify(report.pier_before) === JSON.stringify(report.pier_after);
  const distsOk = Array.isArray(distFit) && distFit.every((d) => d <= 40)
    && Array.isArray(distZoomed) && distZoomed.every((d) => d <= 40);

  report.pier4_expected = {
    verdict: pierBefore[4]?.verdict,
    marks: (pierBefore[4]?.finding_marks || []).length,
    circles: (pierBefore[4]?.annotations || []).length
  };

  report.ok = fanOk
    && leaders >= 2
    && dots >= 1
    && (tipBox?.width || 0) >= 420
    && tipFont === '18px'
    && typedPhoto === NOTE
    && notePhoto === NOTE
    && typedZoom === NOTE
    && noteZoom === NOTE
    && distsOk
    && mobile.left >= -1
    && mobile.right <= 400
    && pierUntouched;

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
