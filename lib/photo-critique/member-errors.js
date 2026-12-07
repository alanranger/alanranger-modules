/** Plain-English errors for members — never expose model, tokens, or schema wording. */

const MEMBER_CRITIQUE_FAILURE =
  'Something went wrong finishing your critique. You haven\'t been charged. Please try again.';

function memberFacingRunError(raw) {
  const s = String(raw || '').trim();
  if (!s) return MEMBER_CRITIQUE_FAILURE;
  if (s === 'Critique failed') return MEMBER_CRITIQUE_FAILURE;
  if (/no credits left|no critiques left/i.test(s)) return s;
  if (/pack critiques are paused/i.test(s)) return s;
  if (/pick an intention/i.test(s)) return s;
  if (/choose a jpg/i.test(s)) return s;
  if (/timed out waiting/i.test(s)) {
    return 'Your critique is taking longer than usual. Please try again in a moment.';
  }
  if (/not authenticated|forbidden|origin not allowed/i.test(s)) return s;
  return MEMBER_CRITIQUE_FAILURE;
}

module.exports = {
  MEMBER_CRITIQUE_FAILURE,
  memberFacingRunError
};