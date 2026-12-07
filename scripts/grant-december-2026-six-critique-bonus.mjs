/**
 * One-off December 2026 promo: +6 critique credits for 23 authorised annual members.
 * Idempotent on (account_id, source_ref, reason=promo).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });

const SOURCE_REF = 'gpt-2026-12-07-december-photo-critique-six-bonus-credits';
const EXPIRES_AT = '2027-01-01T00:00:00.000Z';
const NOTE = 'December 2026 bonus, approved by Alan';

/** Authorised cohort — must match GPT handover file exactly. */
const MEMBER_IDS = [
  'mem_cmu4oosyk04my0sox4jdhcmse',
  'mem_cmru32q3y03rw0rrwa5xv4kyc',
  'mem_cmktul0wd43in0stqcehj0927',
  'mem_cmrwmawfb0afw0sux4o2o6q3o',
  'mem_cmt73mlin0fsk0spsg05khqz1',
  'mem_cmpfs74nb0fl10ur82g4fg9ix',
  'mem_cmjyhsqat0go40smta0e6go6q',
  'mem_cmlz6x85c2ckx0sqecx5xf5ly',
  'mem_cmkwhmw4h4ii80ssoh1yc8zes',
  'mem_cml18909d08kc0roeblen96wn',
  'mem_cmkvavmh84fck0sr6buvchmsf',
  'mem_cmke9v3qw0q6z0ssagfieb1nx',
  'mem_cmkiiml0w1ou80sr6786l4mpc',
  'mem_cmv5hg10o14270soreyao99ct',
  'mem_cmkpt9h2y3d3l0stq1j6j9iwh',
  'mem_cmjzdw2u80ptj0sqi0721hete',
  'mem_cmp2jbm1j12ip0topd5s701lq',
  'mem_cmm4ryqed3gi00soe1hnv7en3',
  'mem_cmolalmvv06y50sqddsr64rmg',
  'mem_cmnudipl30lp20soi6ozv3lft',
  'mem_cmqxw7z9q0aay0st3hmaefudu',
  'mem_cmqmkkx950dkq0sn97olugf8n',
  'mem_cmreumimf0k8z0sr7fdwnhxmg'
];

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function ensureAccount(memberstackId, email) {
  const { data: existing } = await sb
    .from('credit_accounts')
    .select('*')
    .eq('memberstack_id', memberstackId)
    .maybeSingle();
  if (existing) {
    if (email && !existing.email) {
      await sb.from('credit_accounts').update({ email }).eq('id', existing.id);
    }
    return existing;
  }
  const { data, error } = await sb
    .from('credit_accounts')
    .insert({ memberstack_id: memberstackId, email, is_unlimited: false })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data;
}

async function grantPromo(accountId) {
  const { data: dup } = await sb
    .from('credit_ledger')
    .select('id')
    .eq('account_id', accountId)
    .eq('reason', 'promo')
    .eq('source_ref', SOURCE_REF)
    .maybeSingle();
  if (dup) return { skipped: true };
  const { error } = await sb.from('credit_ledger').insert({
    account_id: accountId,
    delta: 6,
    reason: 'promo',
    source_ref: SOURCE_REF,
    expires_at: EXPIRES_AT,
    created_by: 'grant-december-2026-six-critique-bonus',
    note: NOTE
  });
  if (error) throw new Error(error.message);
  return { skipped: false };
}

async function main() {
  if (MEMBER_IDS.length !== 23) throw new Error(`expected 23 ids, got ${MEMBER_IDS.length}`);
  const unique = new Set(MEMBER_IDS);
  if (unique.size !== 23) throw new Error('duplicate member ids in cohort');

  let created = 0;
  let skipped = 0;
  for (const memberId of MEMBER_IDS) {
    const { data: cache, error: cacheErr } = await sb
      .from('ms_members_cache')
      .select('email, plan_summary')
      .eq('member_id', memberId)
      .maybeSingle();
    if (cacheErr) throw new Error(cacheErr.message);
    if (!cache?.email) throw new Error(`no ms_members_cache row for ${memberId}`);

    const account = await ensureAccount(memberId, cache.email);
    const r = await grantPromo(account.id);
    if (r.skipped) skipped += 1;
    else created += 1;
  }

  const { data: rows, error } = await sb
    .from('credit_ledger')
    .select('id, account_id, delta, expires_at, credit_accounts(memberstack_id)')
    .eq('reason', 'promo')
    .eq('source_ref', SOURCE_REF);
  if (error) throw new Error(error.message);

  const totalDelta = (rows || []).reduce((s, r) => s + r.delta, 0);
  console.log(JSON.stringify({
    grants_inserted_this_run: created,
    grants_skipped_existing: skipped,
    ledger_rows: rows?.length ?? 0,
    total_credits: totalDelta
  }, null, 2));

  for (const r of rows || []) {
    const mid = r.credit_accounts?.memberstack_id || '?';
    console.log(`${mid}\t${r.delta}\t${r.expires_at}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});