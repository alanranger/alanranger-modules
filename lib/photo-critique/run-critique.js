const Anthropic = require('@anthropic-ai/sdk');
const { validateCritique, mockCritique } = require('./schema');
const { measureBuffer, downscaleLongEdge } = require('./measure');
const { downloadImage, deleteWorkingAndCrops, WORKING } = require('./storage');

const DEFAULT_MODEL = 'claude-opus-5-5';

async function liveCriteria(sb) {
  const { data, error } = await sb
    .from('critique_criteria_versions')
    .select('id, version_label, full_text')
    .eq('is_live', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('no live criteria version');
  return data;
}

async function workedExamples(sb, genre, limit = 2) {
  const { data } = await sb
    .from('critique_reviews')
    .select('critique_id, gap_tags, critiques!inner(id, genre, critique, intention)')
    .eq('is_worked_example', true)
    .order('reviewed_at', { ascending: false })
    .limit(20);
  const rows = data || [];
  const same = rows.filter((r) => r.critiques?.genre && genre && r.critiques.genre === genre);
  const pick = (same.length ? same : rows).slice(0, limit);
  return pick.map((r) => ({
    genre: r.critiques.genre,
    intention: r.critiques.intention,
    critique: r.critiques.critique,
    gap_tags: r.gap_tags
  }));
}

function parseJson(text) {
  const raw = String(text || '').trim();
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1].trim() : raw;
  return JSON.parse(body);
}

async function callClaude({ criteriaText, model, intention, genre, edited, measurements, workingJpeg, cropJpegs, examples }) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const content = [
    {
      type: 'text',
      text: `Return ONLY valid JSON matching the required schema. Intention: ${intention || '(none — Route B technical gate + 3 suggestions)'}. Genre: ${genre || 'unspecified'}. Already edited: ${edited ? 'yes' : 'no'}.\nMeasurements JSON:\n${JSON.stringify(measurements)}\nWorked examples (up to 2):\n${JSON.stringify(examples || [])}`
    },
    {
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: workingJpeg.toString('base64') }
    }
  ];
  for (const crop of cropJpegs) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: crop.toString('base64') }
    });
  }
  const resp = await client.messages.create({
    model,
    max_tokens: 4096,
    system: [
      {
        type: 'text',
        text: criteriaText,
        cache_control: { type: 'ephemeral' }
      },
      {
        type: 'text',
        text: 'Output a single JSON object with keys: title, at_a_glance{see,feel,technique each with sentence,status(ok|attention),step_range}, step1..step4 {body,tags{question,judgement_area}, and step4 also why_it_matters+lesson_link{title,url}}, technique_lines[{ok,text}], edits[string<=4], next_time_habit, four_questions[{question,answer,step}], judgement_areas[{area,question,answer,status,step}], diagnosis_type, principle, photo_description, suggested_intentions (exactly 3 strings only when intention was empty; else null).'
      }
    ],
    messages: [{ role: 'user', content }]
  });
  const text = (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const usage = resp.usage || {};
  return {
    raw: text,
    tokens_in: (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0),
    tokens_out: usage.output_tokens || 0
  };
}

function costPence(tokensIn, tokensOut) {
  // Rough placeholder pricing for logging; not billed from this figure.
  const inUsd = (tokensIn / 1e6) * 15;
  const outUsd = (tokensOut / 1e6) * 75;
  return Math.round((inUsd + outUsd) * 100 * 100) / 100;
}

async function loadAssets(sb, critiqueId) {
  const { data: images, error } = await sb
    .from('critique_images')
    .select('kind, bucket, storage_path, deleted_at')
    .eq('critique_id', critiqueId)
    .is('deleted_at', null);
  if (error) throw new Error(error.message);
  const byKind = Object.fromEntries((images || []).map((i) => [i.kind, i]));
  if (!byKind.working) throw new Error('working image missing');
  const workingBuf = await downloadImage(sb, byKind.working.bucket, byKind.working.storage_path);
  const crops = [];
  for (let i = 0; i < 9; i += 1) {
    const row = byKind[`crop_${i}`];
    if (!row) throw new Error(`crop_${i} missing`);
    crops.push(await downloadImage(sb, row.bucket, row.storage_path));
  }
  return { workingBuf, crops };
}

async function runCritiquePipeline(sb, critique, { keepWorking = false } = {}) {
  const model = process.env.CRITIQUE_MODEL || DEFAULT_MODEL;
  const criteria = await liveCriteria(sb);
  const { workingBuf, crops } = await loadAssets(sb, critique.id);
  const measurements = await measureBuffer(workingBuf);

  let critiqueJson;
  let tokens_in = 0;
  let tokens_out = 0;

  if (model === 'mock' || !process.env.ANTHROPIC_API_KEY) {
    critiqueJson = mockCritique({
      intention: critique.intention,
      genre: critique.genre,
      route: critique.route
    });
  } else {
    const examples = await workedExamples(sb, critique.genre);
    const workingJpeg = await downscaleLongEdge(workingBuf, 2576);
    let parsed = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const out = await callClaude({
          criteriaText: criteria.full_text,
          model,
          intention: critique.intention,
          genre: critique.genre,
          edited: critique.edited,
          measurements,
          workingJpeg,
          cropJpegs: crops,
          examples
        });
        tokens_in += out.tokens_in;
        tokens_out += out.tokens_out;
        parsed = parseJson(out.raw);
        const bad = validateCritique(parsed);
        if (bad) throw new Error(bad);
        break;
      } catch (e) {
        lastErr = e;
        parsed = null;
      }
    }
    if (!parsed) throw lastErr || new Error('invalid critique JSON');
    critiqueJson = parsed;
  }

  const waitingForIntention = !critique.intention;
  const patch = {
    measurements,
    critique: critiqueJson,
    criteria_version_id: criteria.id,
    model,
    tokens_in,
    tokens_out,
    cost_pence: costPence(tokens_in, tokens_out),
    route: critique.intention ? (critique.route || 'A') : 'B',
    suggested_intentions: waitingForIntention ? (critiqueJson.suggested_intentions || null) : null,
    status: waitingForIntention ? 'awaiting_intention' : 'complete'
  };

  const { error } = await sb.from('critiques').update(patch).eq('id', critique.id);
  if (error) throw new Error(error.message);

  const source = critique.source || 'member';
  if (!keepWorking && source === 'member' && patch.status === 'complete') {
    await deleteWorkingAndCrops(sb, critique.id);
  }

  return { ...critique, ...patch, criteria };
}

module.exports = {
  runCritiquePipeline,
  liveCriteria,
  DEFAULT_MODEL,
  WORKING
};
