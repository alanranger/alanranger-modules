/**
 * One-release forwarder. Prefer /api/photo-critique/admin-credits.
 * Remove after clients have switched.
 */
module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/pc-admin-credits.js→admin-credits');
  res.setHeader('Deprecation', 'true');
  res.setHeader('Link', '</api/photo-critique/admin-credits>; rel="successor-version"');
  return require('./photo-critique/admin-credits')(req, res);
};
