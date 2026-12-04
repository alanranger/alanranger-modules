/** Temporary audit header — which handler file answered. */
function setArRoute(res, filePath) {
  try {
    res.setHeader('x-ar-route', filePath);
  } catch (_e) { /* headers may be sent */ }
}

module.exports = { setArRoute };
