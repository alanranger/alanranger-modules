export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '1mb' } } };

export default function arPcPick(req, res) {
  res.setHeader('x-ar-handler', 'ar-pc-pick');
  return res.status(200).json({ marker: 'AR_PC_PICK_V1', method: req.method });
}
