export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '1mb' } } };

/** Bare probe — no photo-critique imports. */
export default function barePickProbe(req, res) {
  res.setHeader('x-ar-handler', 'bare-pick-probe');
  return res.status(200).json({
    marker: 'BARE_PICK_V1',
    method: req.method,
    hasBody: !!req.body
  });
}
