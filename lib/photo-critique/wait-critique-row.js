/**
 * Bench/test helper: poll a critique row. Never POST /run while
 * status is measuring or critiquing.
 */
const IN_PROGRESS = ['measuring', 'critiquing'];

async function waitCritiqueRow(sb, id, { maxMs = 6 * 60 * 1000, intervalMs = 5000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const { data } = await sb.from('critiques').select('*').eq('id', id).maybeSingle();
    if (data && !IN_PROGRESS.includes(data.status)) return data;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  const { data } = await sb.from('critiques').select('*').eq('id', id).maybeSingle();
  return data || null;
}

module.exports = { waitCritiqueRow, IN_PROGRESS };
