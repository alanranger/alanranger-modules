export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '1mb' } } };
const handler = require('../../../api/photo-critique/choose-intention');
export default handler;
