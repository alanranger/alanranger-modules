/**
 * Harness test-data manifest + wipe for invite-only critique demo (production-safe).
 * Only touches @*.test / +demo-pw emails and demo_* member rows tied to harness invites.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });

const require = createRequire(import.meta.url);
const { wipeHarnessDemoData, inviteByMember } = require('../lib/photo-critique/demo-invite.js');
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');
const { isHarnessEmail } = require('../lib/photo-critique/demo-otp.js');

const OUT =
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2026-12-23-critique-demo';

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function harnessManifest(client = sb()) {
  const { data: invites } = await client.from('critique_demo_invites').select('id,email,member_id');
  const harnessInvites = (invites || []).filter((r) => isHarnessEmail(r.email));
  const { data: demoAccts } = await client.from('credit_accounts').select('id,email,memberstack_id,is_demo_invite').eq('is_demo_invite', true);
  const harnessAccts = (demoAccts || []).filter((r) => isHarnessEmail(r.email));
  const acctIds = harnessAccts.map((a) => a.id);
  let ledgerGrants = 0;
  let ledgerDebits = 0;
  if (acctIds.length) {
    const { data: ledger } = await client.from('credit_ledger').select('delta,reason').in('account_id', acctIds);
    for (const row of ledger || []) {
      if (row.reason === 'demo_invite') ledgerGrants += 1;
      if (row.reason === 'critique_used') ledgerDebits += 1;
    }
  }
  const memberIds = [...new Set([
    ...harnessInvites.map((i) => i.member_id).filter(Boolean),
    ...harnessAccts.map((a) => a.memberstack_id).filter(Boolean)
  ])];
  let demoCritiques = 0;
  if (memberIds.length) {
    const { count } = await client.from('critiques').select('id', { count: 'exact', head: true }).in('member_id', memberIds);
    demoCritiques = count || 0;
  }
  const { count: orphanDemo } = await client
    .from('critiques')
    .select('id', { count: 'exact', head: true })
    .like('member_id', 'demo_%');
  return {
    at: new Date().toISOString(),
    critique_demo_invites: harnessInvites.length,
    credit_accounts_demo_invite: harnessAccts.length,
    credit_ledger_demo_invite_grants: ledgerGrants,
    credit_ledger_critique_used_debits: ledgerDebits,
    critiques_on_harness_members: demoCritiques,
    critiques_member_id_demo_prefix: orphanDemo || 0
  };
}

async function purgeOrphanHarnessCritiques(client) {
  const { data: rows } = await client.from('critiques').select('id,member_id').like('member_id', 'demo_%');
  for (const row of rows || []) {
    const inv = await inviteByMember(client, row.member_id);
    if (!inv || isHarnessEmail(inv.email)) await deleteCritiqueAndStorage(client, row.id);
  }
}

async function writeManifest(label, manifest) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `harness-manifest-${label}.json`);
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(label, manifest);
  return file;
}

async function runCli() {
  const wipe = process.argv.includes('--wipe');
  const client = sb();
  const before = await harnessManifest(client);
  await writeManifest('before', before);
  if (wipe) {
    await wipeHarnessDemoData(client);
    await purgeOrphanHarnessCritiques(client);
  }
  const after = await harnessManifest(client);
  await writeManifest(wipe ? 'after' : 'peek', after);
}

const launched = process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
if (launched) await runCli();