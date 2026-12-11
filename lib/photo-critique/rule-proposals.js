/** Classify approved rule proposals against live criteria text. */

function norm(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function proposalNeedle(text) {
  return norm(text).slice(0, 96);
}

function textHasProposal(fullText, proposedText) {
  const n = proposalNeedle(proposedText);
  return n.length >= 32 && norm(fullText).includes(n);
}

function appendProposal(fullText, p) {
  if (textHasProposal(fullText, p.proposed_text)) return String(fullText || '');
  return `${String(fullText || '').trimEnd()}\n\n## Approved rule addition (${p.section})\n${p.proposed_text}\n`;
}

function classifyProposal(p, { liveText, liveLabel, byId } = {}) {
  if (p.status !== 'approved') {
    return { live_state: p.status || 'pending', live_label: p.status || 'pending' };
  }
  if (p.superseded_by) {
    const other = byId && byId[p.superseded_by];
    const who = other && other.section ? other.section : 'a later proposal';
    return { live_state: 'superseded', live_label: `superseded by ${who}` };
  }
  if (textHasProposal(liveText, p.proposed_text)) {
    return { live_state: 'live', live_label: `approved · live in ${liveLabel || 'live'}` };
  }
  return { live_state: 'not_live', live_label: 'approved, not live: test pending' };
}

function mergeLiveWithApproved(liveText, proposals) {
  const list = proposals || [];
  const byId = Object.fromEntries(list.map((p) => [p.id, p]));
  let full_text = liveText || '';
  const included = [];
  const omitted = [];
  for (const p of list) {
    if (p.status !== 'approved') continue;
    if (p.superseded_by) {
      omitted.push({ id: p.id, section: p.section, reason: 'superseded by a later approved proposal' });
      continue;
    }
    if (textHasProposal(full_text, p.proposed_text)) continue;
    full_text = appendProposal(full_text, p);
    included.push({ id: p.id, section: p.section });
  }
  return { full_text, included, omitted };
}

module.exports = {
  norm,
  proposalNeedle,
  textHasProposal,
  appendProposal,
  classifyProposal,
  mergeLiveWithApproved
};
