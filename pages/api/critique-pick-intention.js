export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '1mb' } } };

/**
 * Outside /api/photo-critique/* so legacy api/photo-critique/[id] cannot swallow it.
 * Root cause of dead Route B clicks: choose-intention was dispatched as run.js.
 */
const handler = require('../../api/photo-critique/choose-intention');

export default async function critiquePickIntention(req, res) {
  res.setHeader('x-ar-handler', 'critique-pick-intention');
  if (req.headers['x-ar-probe'] === '1') {
    return res.status(200).json({ handler: 'critique-pick-intention', ok: true });
  }
  return handler(req, res);
}
