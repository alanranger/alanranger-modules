export const config = { api: { bodyParser: { sizeLimit: '1mb' } } };
const handler = require('../../../api/photo-critique/upload-urls');
export default handler;
