/** Shared helpers for member feedback + optional "tell us why" note. */

const MAX_NOTE = 1000;
const FEEDBACK_VALUES = ['yes', 'partly', 'not_really'];

/** Strip HTML tags/entities and trim to plain text. */
function stripHtml(raw) {
  return String(raw == null ? '' : raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+\n/g, '\n')
    .trim();
}

/**
 * Validate a feedback POST body and build the critiques update patch.
 * Only touches member_feedback_note / member_feedback_at when a non-empty
 * note is supplied, so an answer-only save never clears an existing note.
 * Returns { ok, update } or { ok:false, status, error }.
 */
function buildFeedbackUpdate(body) {
  const feedback = body && body.member_feedback;
  if (!FEEDBACK_VALUES.includes(feedback)) {
    return { ok: false, status: 400, error: 'member_feedback must be yes, partly, or not_really' };
  }
  const update = { member_feedback: feedback };
  if (body && Object.prototype.hasOwnProperty.call(body, 'note')) {
    const note = stripHtml(body.note);
    if (note.length > MAX_NOTE) {
      return { ok: false, status: 400, error: `Note must be ${MAX_NOTE} characters or fewer` };
    }
    if (note) {
      update.member_feedback_note = note;
      update.member_feedback_at = new Date().toISOString();
    }
  }
  return { ok: true, update };
}

module.exports = { MAX_NOTE, FEEDBACK_VALUES, stripHtml, buildFeedbackUpdate };
