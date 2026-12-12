import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');
const { markSpendAsTest } = require('../lib/photo-critique/api-spend-log.js');

export function keepTestRows() {
  return process.env.KEEP_TEST_ROWS === '1';
}

export async function cleanupPwMember(client, memberId) {
  if (keepTestRows()) return { kept: true, deleted: [] };
  if (!String(memberId || '').startsWith('pw-')) {
    throw new Error(`refusing cleanup of non-pw member ${memberId}`);
  }
  const { data: rows } = await client.from('critiques').select('id').eq('member_id', memberId);
  const ids = (rows || []).map((r) => r.id);
  await markSpendAsTest(client, { memberId, critiqueIds: ids });
  const deleted = [];
  for (const id of ids) {
    await deleteCritiqueAndStorage(client, id);
    deleted.push(id);
  }
  return { kept: false, deleted };
}
