/**
 * Q1235 — hover tips + safe model-answer control on throwaway critique; delete afterwards.
 * Leave 0 worked examples; do not touch pier-final reviews.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://alanranger-modules.vercel.app';
const OUT = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1235-model-answer-tips';
const MEMBER_ID = 'mem_cmlawp8jq09ka0sqe90ya793t';
const PIER4 = 'f15f10b9-8d44-44c5-8dff-3da78445fb22';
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

async function tipTitles(page) {
  return page.evaluate(() => {
    const sel = [
      '[data-testid="verdict-match"]',
      '[data-testid="verdict-partial"]',
      '[data-testid="verdict-miss"]',
      '[data-testid="done-next"]',
      '[data-testid="model-answer-open"]',
      'textarea[title]',
      'canvas[title]',
      'a[title]',
      'button[title]'
    ].join(',');
    return [...document.querySelectorAll(sel)].map((el) => ({
      tag: el.tagName.toLowerCase(),
      testid: el.getAttribute('data-testid') || '',
      text: (el.innerText || el.getAttribute('aria-label') || '').slice(0, 60),
      title: el.getAttribute('title') || ''
    }));
  });
}

async function main() {
  const { count: workedBefore } = await sb.from('critique_reviews').select('id', { count: 'exact', head: true }).eq('is_worked_example', true);
  const { data: pierBefore } = await sb.from('critique_reviews')
    .select('verdict, finding_marks, annotations, is_worked_example, missed_notes, gap_tags')
    .eq('critique_id', PIER4).single();

  const { data: donor } = await sb.from('critiques').select('*').eq('id', PIER4).single();
  const { data: row, error } = await sb.from('critiques').insert({
    member_id: MEMBER_ID,
    source: 'test_batch',
    batch_label: 'q1235-throwaway',
    status: 'complete',
    route: 'A',
    intention: donor.intention,
    intention_source: 'own_upload',
    genre: 'Landscape',
    edited: true,
    critique: donor.critique,
    cost_pence: 0,
    upload_filename: 'q1235-throwaway.jpg',
    source_width: donor.source_width,
    source_height: donor.source_height
  }).select('id').single();
  if (error) throw error;
  const critiqueId = row.id;

  const { data: imgs } = await sb.from('critique_images').select('*').eq('critique_id', donor.id);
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
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript((a) => {
    sessionStorage.setItem('ar_admin_session', a);
    localStorage.setItem('ar_admin_session_ls', a);
    sessionStorage.setItem('ar_critique_session', a);
    localStorage.setItem('ar_critique_session_ls', a);
  }, adminToken);

  const page = await ctx.newPage();
  await page.goto(`${BASE}/academy/admin/critiques/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('verdict-match').waitFor({ timeout: 90000 });

  const modelDisabled = !(await page.getByTestId('model-answer-open').isEnabled());
  const modelTipNoVerdict = await page.getByTestId('model-answer-open').getAttribute('title');

  await page.getByTestId('verdict-partial').click();
  await page.waitForTimeout(800);

  const modelEnabled = await page.getByTestId('model-answer-open').isEnabled();
  await page.getByTestId('model-answer-open').click();
  await page.getByTestId('model-answer-confirm').waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, 'confirm-panel.png') });

  const { data: beforeCancel } = await sb.from('critique_reviews')
    .select('is_worked_example, verdict, annotations, finding_marks, missed_notes, gap_tags')
    .eq('critique_id', critiqueId).maybeSingle();

  await page.getByTestId('model-answer-confirm-cancel').click();
  await page.waitForTimeout(400);
  const confirmGone = await page.getByTestId('model-answer-confirm').count() === 0;

  const { data: afterCancel } = await sb.from('critique_reviews')
    .select('is_worked_example, verdict, annotations, finding_marks, missed_notes, gap_tags')
    .eq('critique_id', critiqueId).maybeSingle();

  await page.getByTestId('model-answer-open').click();
  await page.getByTestId('model-answer-confirm-yes').click();
  await page.getByTestId('model-answer-on').waitFor({ timeout: 15000 });
  await page.screenshot({ path: path.join(OUT, 'model-answer-on.png') });

  const { data: afterConfirm } = await sb.from('critique_reviews')
    .select('*')
    .eq('critique_id', critiqueId).single();

  await page.goto(`${BASE}/academy/admin/critiques`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('model-answers-toggle').waitFor({ timeout: 60000 });
  await page.getByTestId('model-answers-toggle').click();
  await page.getByTestId(`model-answer-row-${critiqueId}`).waitFor({ timeout: 15000 });
  const listLabel = await page.getByTestId('model-answers-toggle').innerText();
  await page.screenshot({ path: path.join(OUT, 'list-panel.png') });

  await page.getByTestId(`model-answer-off-${critiqueId}`).click();
  await page.waitForTimeout(1500);
  await page.getByTestId('model-answers-toggle').click().catch(() => {});
  await page.waitForTimeout(500);

  const { data: afterOff } = await sb.from('critique_reviews')
    .select('is_worked_example, verdict, annotations, finding_marks, missed_notes, gap_tags')
    .eq('critique_id', critiqueId).single();

  await page.goto(`${BASE}/academy/admin/critiques/${critiqueId}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('model-answer-open').waitFor({ timeout: 60000 });
  const tips = await tipTitles(page);
  const emptyTips = tips.filter((t) => !String(t.title || '').trim());
  await page.screenshot({ path: path.join(OUT, 'review-tips.png') });

  await browser.close();

  const { count: workedAfter } = await sb.from('critique_reviews').select('id', { count: 'exact', head: true }).eq('is_worked_example', true);
  const { data: pierAfter } = await sb.from('critique_reviews')
    .select('verdict, finding_marks, annotations, is_worked_example, missed_notes, gap_tags')
    .eq('critique_id', PIER4).single();

  await wipeCritique(critiqueId);

  const { count: workedFinal } = await sb.from('critique_reviews').select('id', { count: 'exact', head: true }).eq('is_worked_example', true);

  const collateralOk = afterConfirm
    && afterConfirm.is_worked_example === true
    && afterConfirm.verdict === (beforeCancel?.verdict || afterCancel?.verdict || 'partial')
    && JSON.stringify(afterConfirm.annotations || null) === JSON.stringify(afterCancel?.annotations || null)
    && JSON.stringify(afterConfirm.finding_marks || null) === JSON.stringify(afterCancel?.finding_marks || null)
    && String(afterConfirm.missed_notes || '') === String(afterCancel?.missed_notes || '')
    && JSON.stringify(afterConfirm.gap_tags || []) === JSON.stringify(afterCancel?.gap_tags || []);

  const report = {
    model_disabled_no_verdict: modelDisabled,
    model_tip_no_verdict: modelTipNoVerdict,
    model_enabled_after_verdict: modelEnabled,
    cancel_hides_confirm: confirmGone,
    cancel_left_worked_false: afterCancel?.is_worked_example === false,
    confirm_set_worked: afterConfirm?.is_worked_example === true,
    list_label: listLabel,
    switch_off_cleared: afterOff?.is_worked_example === false,
    empty_tips: emptyTips,
    tips_sample: tips.slice(0, 20),
    worked_before: workedBefore || 0,
    worked_after_test: workedAfter || 0,
    worked_final: workedFinal || 0,
    collateral_ok: collateralOk,
    pier4_untouched: JSON.stringify(pierBefore) === JSON.stringify(pierAfter),
    ok: false
  };

  report.ok = modelDisabled
    && /Pick a verdict first/i.test(modelTipNoVerdict || '')
    && modelEnabled
    && confirmGone
    && afterCancel?.is_worked_example === false
    && afterConfirm?.is_worked_example === true
    && /Model answers in use:\s*1/i.test(listLabel)
    && afterOff?.is_worked_example === false
    && emptyTips.length === 0
    && (workedFinal || 0) === 0
    && collateralOk
    && report.pier4_untouched;

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
