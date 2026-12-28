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

function rowMatches(r, orderId) {
  if (r.order_id === orderId) return true;
  return (r.order_ids || []).includes(orderId);
}

function patchRow(list, orderId, extra) {
  return (list || []).map((r) => (rowMatches(r, orderId) ? { ...r, ...extra } : r));
}

function markRowSent(preview, orderId, sentAt) {
  if (!preview || !preview.sections) return preview;
  const sections = preview.sections;
  return {
    ...preview,
    sections: {
      ...sections,
      go: patchRow(sections.go, orderId, { sent_at: sentAt, send_error: '', sent_automatically: false }),
      ask: patchRow(sections.ask, orderId, { sent_at: sentAt, send_error: '', sent_automatically: false })
    }
  };
}

function markRowSendFail(preview, orderId, error) {
  if (!preview || !preview.sections) return preview;
  const sections = preview.sections;
  return {
    ...preview,
    sections: {
      ...sections,
      go: patchRow(sections.go, orderId, { send_error: error || 'Failed' }),
      ask: patchRow(sections.ask, orderId, { send_error: error || 'Failed' })
    }
  };
}

module.exports = { patchPreviewDecision, markRowSent, markRowSendFail };
