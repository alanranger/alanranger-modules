export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '1mb' } } };

// Explicit pages route so Next serves this file (not api/[id] catch-all).
const handler = require('../../../api/photo-critique/choose-intention');

export default async function chooseIntentionPage(req, res) {
  res.setHeader('x-ar-handler', 'pages-choose-intention');
  if (req.headers['x-ar-probe'] === 'choose-intention') {
    return res.status(200).json({ handler: 'pages-choose-intention', ok: true });
  }
  return handler(req, res);
}
