/**
 * Explicit root-api route (not pages/, not [id] catch-all).
 * Same behaviour as choose-intention — kept so the UI can call a stable path.
 */
module.exports = require('./choose-intention');
