/**
 * One-release redirect. Prefer /api/photo-critique/admin-credits.
 * Remove after clients have switched. (Cross-lambda require() 500s on Vercel.)
 */
module.exports = async (req, res) => {
  try {
    res.setHeader('x-ar-route', 'api/pc-admin-credits.js→redirect');
    res.setHeader('Deprecation', 'true');
    res.setHeader('Link', '</api/photo-critique/admin-credits>; rel="successor-version"');
  } catch (_e) { /* ignore */ }
  const q = String(req.url || '').includes('?') ? String(req.url).slice(String(req.url).indexOf('?')) : '';
  res.setHeader('Location', `/api/photo-critique/admin-credits${q}`);
  return res.status(308).end();
};
