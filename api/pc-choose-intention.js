/**
 * One-release redirect. Prefer /api/photo-critique/choose-intention.
 * Remove after clients have switched. (Cross-lambda require() 500s on Vercel.)
 */
module.exports = async (req, res) => {
  try {
    res.setHeader('x-ar-route', 'api/pc-choose-intention.js→redirect');
    res.setHeader('Deprecation', 'true');
    res.setHeader('Link', '</api/photo-critique/choose-intention>; rel="successor-version"');
  } catch (_e) { /* ignore */ }
  const q = String(req.url || '').includes('?') ? String(req.url).slice(String(req.url).indexOf('?')) : '';
  res.setHeader('Location', `/api/photo-critique/choose-intention${q}`);
  return res.status(308).end();
};
