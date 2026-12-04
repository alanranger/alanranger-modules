/**
 * One-release forwarder. Prefer /api/photo-critique/choose-intention.
 * Remove after clients have switched.
 */
module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/pc-choose-intention.js→choose-intention');
  res.setHeader('Deprecation', 'true');
  res.setHeader('Link', '</api/photo-critique/choose-intention>; rel="successor-version"');
  return require('./photo-critique/choose-intention')(req, res);
};
