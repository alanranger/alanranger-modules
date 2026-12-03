export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '1mb' } } };

/** Pages-only route — avoids legacy root api/[id] catching choose-intention as run. */
const handler = require('../../../api/photo-critique/choose-intention');

export default async function pickIntention(req, res) {
  res.setHeader('x-ar-handler', 'pages-pick-intention');
  return handler(req, res);
}
