/** Client-side chunked prepare + submit for rules_test batches (mirrors admin test batches). */
export async function prepareAndSubmitRulesTest(adminFetch, batchId, totalHint, onProgress) {
  let remaining = typeof totalHint === 'number' ? totalHint : 1;
  let total = typeof totalHint === 'number' ? totalHint : null;
  while (remaining > 0) {
    const done = total != null ? total - remaining : 0;
    const current = total != null ? Math.min(total, done + 1) : null;
    const pct = total != null ? Math.round((done / total) * 100) : null;
    if (onProgress) {
      onProgress({
        label: current != null ? `Preparing ${current} of ${total}` : 'Preparing photos…',
        pct
      });
    }
    const prep = await adminFetch('/api/admin/critiques', {
      method: 'POST',
      body: JSON.stringify({ action: 'prepare_batch', batch_id: batchId, limit: 1 })
    });
    const prepData = await prep.json().catch(() => ({}));
    if (!prep.ok) throw new Error(prepData.error || 'Prepare failed');
    remaining = prepData.remaining ?? 0;
    if (total == null && prepData.uploading != null) total = prepData.uploading;
  }
  if (onProgress) onProgress({ label: 'Submitting batch to Anthropic…', pct: total != null ? 100 : null });
  const enq = await adminFetch('/api/admin/critiques', {
    method: 'POST',
    body: JSON.stringify({ action: 'submit_batch', batch_id: batchId })
  });
  const enqData = await enq.json().catch(() => ({}));
  if (!enq.ok) throw new Error(enqData.error || 'Submit failed');
  return enqData;
}