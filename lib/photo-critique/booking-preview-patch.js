/** Client-side patch for booking approval preview after a single decide. */

function withDecision(list, row, decision) {
  const key = (row && row.order_id) || '';
  return (list || []).map((r) => (r.order_id === key ? { ...r, decision: decision || '' } : r));
}

function patchPreviewDecision(preview, row, decision) {
  if (!preview || !preview.sections) return preview;
  const sections = preview.sections;
  const found = [...(sections.go || []), ...(sections.ask || [])].some((r) => r.order_id === (row && row.order_id));
  if (!found) return preview;
  return {
    ...preview,
    sections: {
      ...sections,
      go: withDecision(sections.go, row, decision),
      ask: withDecision(sections.ask, row, decision)
    }
  };
}

module.exports = { patchPreviewDecision };
