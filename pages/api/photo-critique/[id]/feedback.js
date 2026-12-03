const handler = require('../../../../api/photo-critique/[id]');
export default async function feedback(req, res) {
  req.url = `/api/photo-critique/${req.query.id}/feedback`;
  return handler(req, res);
}
