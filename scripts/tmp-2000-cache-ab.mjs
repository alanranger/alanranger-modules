/**
 * QUESTION 2026-12-04 20:00 — Part 1 caching before/after (robin fixture, Route A: steps + framework).
 * BEFORE = old layout (per-call instructions in `system`, cache_control on the working image, A+B in
 *          parallel → no cross-call cache read).
 * AFTER  = new layout (shared cached prefix: criteria + context + working + crops) with a cache-warm
 *          request, then A+B in parallel → both read the warm's cache.
 * Prints cost + cache_read + wall-clock + quality word counts for both, writes JSON to scripts/output/v-2000/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

for (const line of fs.readFileSync(path.join(root, '.env.smoke.tmp'), 'utf8').split(/\n/)) {
  const i = line.indexOf('=');
  if (i < 0) continue;
  let k = line.slice(0, i).trim();
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  process.env[k] = v; // smoke file is authoritative (shell may point SUPABASE_URL elsewhere)
}

const { measureBuffer, downscaleLongEdge } = require('../lib/photo-critique/measure');
const cc = require('../lib/photo-critique/claude-call');
const { costPenceFromUsage } = require('../lib/photo-critique/pricing');

const MODEL = 'claude-opus-5-5';
const INTENTION = "The robin's bold stare, as if it owns the branch";
const outDir = path.join(root, 'scripts/output/v-2000');
fs.mkdirSync(outDir, { recursive: true });

function cropOrigins(w, h, size) {
  const maxX = Math.max(0, w - size);
  const maxY = Math.max(0, h - size);
  const midX = Math.floor(maxX / 2);
  const midY = Math.floor(maxY / 2);
  return [[0, 0], [midX, 0], [maxX, 0], [0, midY], [midX, midY], [maxX, midY], [0, maxY], [midX, maxY], [maxX, maxY]];
}

async function makeCrop(buf, x, y, size, w, h) {
  const sw = Math.min(size, w - x);
  const sh = Math.min(size, h - y);
  let img = sharp(buf, { failOn: 'none' }).extract({ left: x, top: y, width: sw, height: sh });
  if (sw < size || sh < size) {
    img = img.extend({ top: 0, left: 0, right: size - sw, bottom: size - sh, background: { r: 0, g: 0, b: 0 } });
  }
  return img.jpeg({ quality: 92 }).toBuffer();
}

async function prepareRobin() {
  const original = fs.readFileSync(path.join(root, 'tests/fixtures/wildlife-robin.jpg'));
  const meta = await sharp(original).metadata();
  const w = meta.width;
  const h = meta.height;
  const working4000 = await sharp(original, { failOn: 'none' })
    .resize(4000, 4000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  const measurements = await measureBuffer(working4000);
  const workingJpeg = await downscaleLongEdge(working4000, 2576);
  const crops = [];
  for (const [x, y] of cropOrigins(w, h, 1024)) crops.push(await makeCrop(original, x, y, 1024, w, h));
  return { measurements, workingJpeg, crops, dims: { w, h } };
}

function imageBlocksOld(working, crops) {
  const content = [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: working.toString('base64') }, cache_control: { type: 'ephemeral' } }];
  for (const c of crops) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.toString('base64') } });
  return content;
}

function contextText(args) {
  return `Intention: ${args.intention}. Genre: ${args.genre || 'unspecified'}. Already edited: ${args.edited ? 'yes' : 'no'}.\nMeasurements:\n${JSON.stringify(args.measurements)}\nWorked examples:\n${JSON.stringify(args.examples || [])}`;
}

/** Faithful reproduction of the OLD request: criteria + per-call systemText in `system`,
 *  cache_control only on the working image, instructions split between system and a trailing text. */
function oldRequest(args, systemText, finalText, schema) {
  return {
    model: MODEL,
    max_tokens: cc.FULL_MAX_TOKENS,
    output_config: { format: { type: 'json_schema', schema } },
    system: [
      { type: 'text', text: args.criteriaText, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: systemText }
    ],
    messages: [{ role: 'user', content: [{ type: 'text', text: contextText(args) }, ...imageBlocksOld(args.workingJpeg, args.crops), { type: 'text', text: finalText }] }]
  };
}

function parseJson(resp) {
  const text = (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
  return JSON.parse(text);
}

async function callOld(args, systemText, finalText, schema) {
  const started = Date.now();
  const { createMessage } = require('../lib/photo-critique/anthropic-logged');
  const resp = await createMessage(oldRequest(args, systemText, finalText, schema), {
    call_kind: 'script:tmp-2000-cache-ab',
    is_test: true
  });
  const usage = resp.usage || {};
  return { data: parseJson(resp), usage, ms: Date.now() - started, cost_pence: costPenceFromUsage(MODEL, usage) };
}

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;

function quality(merged) {
  const tech = Array.isArray(merged.technique_lines) ? merged.technique_lines : [];
  return {
    title: merged.title || null,
    step3_words: words(merged.step3 && merged.step3.body),
    step4_words: words(merged.step4 && merged.step4.body),
    technique_lines: tech.length,
    technique_words: tech.reduce((n, t) => n + words(t.text) + words(t.detail), 0),
    main_diagnosis: String((merged.step4 && merged.step4.body) || '').split('. ')[0].trim()
  };
}

function usageRow(label, usage, costPence, ms) {
  return {
    label,
    ms,
    cost_pence: Math.round((costPence || 0) * 100) / 100,
    input_tokens: usage.input_tokens || 0,
    cache_read: usage.cache_read_input_tokens || 0,
    cache_write: usage.cache_creation_input_tokens || 0,
    output_tokens: usage.output_tokens || 0
  };
}

function totals(rows) {
  const sum = (k) => rows.reduce((n, r) => n + (r[k] || 0), 0);
  return { cost_pence: Math.round(sum('cost_pence') * 100) / 100, cache_read: sum('cache_read'), cache_write: sum('cache_write'), input_tokens: sum('input_tokens'), output_tokens: sum('output_tokens') };
}

async function main() {
  const prep = await prepareRobin();
  const args = {
    criteriaText: null, model: MODEL, intention: INTENTION, genre: 'Wildlife', edited: false,
    measurements: prep.measurements, workingJpeg: prep.workingJpeg, cropJpegs: prep.crops, crops: prep.crops, examples: []
  };
  // Live criteria via Supabase
  const { createClient } = require('@supabase/supabase-js');
  const { withSpendContext } = require('../lib/photo-critique/anthropic-logged');
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: crit } = await sb.from('critique_criteria_versions').select('full_text, version_label').eq('is_live', true).maybeSingle();
  args.criteriaText = crit.full_text;

  return withSpendContext({ sb, is_test: true, call_kind: 'script:tmp-2000-cache-ab' }, async () => {
  const report = { model: MODEL, criteria_version: crit.version_label, dims: prep.dims, before: {}, after: {} };

  // ---------- BEFORE ----------
  const b0 = Date.now();
  const [bA, bB] = await Promise.all([
    callOld(args, cc.STEPS_SYSTEM, cc.STEPS_FINAL, cc.CRITIQUE_A_SCHEMA),
    callOld(args, cc.FRAMEWORK_SYSTEM, cc.FRAMEWORK_FINAL, cc.CRITIQUE_B_SCHEMA)
  ]);
  const beforeMs = Date.now() - b0;
  const beforeRows = [usageRow('A steps', bA.usage, bA.cost_pence, bA.ms), usageRow('B framework', bB.usage, bB.cost_pence, bB.ms)];
  report.before = { wall_ms: beforeMs, rows: beforeRows, totals: totals(beforeRows), quality: quality({ ...bA.data, ...bB.data }) };

  // ---------- AFTER ----------
  const a0 = Date.now();
  const warm = await cc.warmCritiqueCache(args);
  const [aA, aB] = await Promise.all([cc.callCritiqueSteps(args), cc.callCritiqueFramework(args)]);
  const afterMs = Date.now() - a0;
  const afterRows = [
    usageRow('warm', warm.usage, warm.cost_pence, warm.warm_ms),
    usageRow('A steps', aA.usage, aA.cost_pence, null),
    usageRow('B framework', aB.usage, aB.cost_pence, null)
  ];
  report.after = { wall_ms: afterMs, warm_ms: warm.warm_ms, rows: afterRows, totals: totals(afterRows), quality: quality({ ...aA.data, ...aB.data }) };

  report.delta = {
    cost_pence: Math.round((report.after.totals.cost_pence - report.before.totals.cost_pence) * 100) / 100,
    wall_ms: afterMs - beforeMs,
    warm_added_ms: warm.warm_ms
  };

  fs.writeFileSync(path.join(outDir, 'cache-ab.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  });
}

main().catch((e) => { console.error('FAILED', e); process.exit(1); });
