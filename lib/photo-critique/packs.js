/** Critique top-up packs: catalogue from credit_plans, Stripe checkout, ledger grant. */

const Stripe = require('stripe');
const { packCheckoutAudience, packCheckoutReturnUrl } = require('../site-urls');
const { ensureAccount, resolveMemberPlan, packRulesFor, syncPlanCacheIfNeeded } = require('./credits');
const { isDemoMemberId, convertDemoOnPackPurchase } = require('./demo-invite');
const {
  normalizeSignupSource,
  normalizeUtm,
  lookupPendingSignupSource
} = require('../signupSource');

const PACK_PREFIX = 'critique_pack_';
const PACK_TERMS =
  'Pack critiques are valid for 12 months from purchase. If you\'re an Academy member, your free monthly critiques are always used first, then your pack critiques. Pack critiques are yours to use, with or without a membership. No VAT is charged.';

function addCalendarMonths(from, months) {
  const src = new Date(from);
  const day = src.getUTCDate();
  const result = new Date(Date.UTC(
    src.getUTCFullYear(),
    src.getUTCMonth() + months,
    day,
    src.getUTCHours(),
    src.getUTCMinutes(),
    src.getUTCSeconds()
  ));
  if (result.getUTCDate() !== day) result.setUTCDate(0);
  return result;
}

function packExpiresAt(from = new Date()) {
  return addCalendarMonths(from, 12).toISOString();
}

function pounds(pence) {
  return (Number(pence) / 100).toFixed(2);
}

function packBadge(credits) {
  if (Number(credits) === 12) return 'MOST POPULAR';
  if (Number(credits) === 25) return 'BEST VALUE';
  return '';
}

function packProductName(credits) {
  return `Photo Critique Pack: ${credits} critiques`;
}

function formatPack(row) {
  const credits = Number(row.credits);
  const pence = Number(row.price_pence);
  const each = credits > 0 ? pence / credits : 0;
  return {
    pack_key: row.plan_key,
    credits,
    price_pence: pence,
    price_label: `£${Number(pence / 100).toFixed(pence % 100 ? 2 : 0)}`,
    each_label: `£${(each / 100).toFixed(2)} each`,
    badge: packBadge(credits),
    stripe_price_id: row.stripe_price_id || null,
    expiry_days: row.expiry_days,
    expiry_rule: row.expiry_rule
  };
}

async function listPackPlans(sb) {
  const { data, error } = await sb
    .from('credit_plans')
    .select('plan_key, credits, price_pence, expiry_days, expiry_rule, stripe_price_id, active')
    .like('plan_key', `${PACK_PREFIX}%`)
    .eq('active', true)
    .order('credits', { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []).map(formatPack);
}

async function packByKey(sb, packKey) {
  if (!packKey || !String(packKey).startsWith(PACK_PREFIX)) return null;
  const { data, error } = await sb
    .from('credit_plans')
    .select('plan_key, credits, price_pence, expiry_days, expiry_rule, stripe_price_id, active')
    .eq('plan_key', packKey)
    .eq('active', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? formatPack(data) : null;
}

function annualOnlyError(_planKind) {
  return 'Buy a critique pack — no membership needed. Pack critiques last 12 months; any free monthly or trial critiques are used first.';
}

function assertCanBuyPacks(rules, planKind) {
  if (rules?.can_buy_packs) return;
  const err = new Error(annualOnlyError(planKind));
  err.code = 'NOT_ANNUAL';
  err.status = 403;
  err.plan = planKind;
  throw err;
}

function packPaidPence(session, cataloguePence) {
  const paid = Number(session && session.amount_total);
  return Number.isFinite(paid) ? paid : cataloguePence;
}

function packCheckoutPayable(session) {
  const status = session && session.payment_status;
  return status === 'paid' || status === 'no_payment_required';
}

function packLedgerNote(packKey, src) {
  const key = String(packKey || '').trim();
  const tag = normalizeSignupSource(src);
  if (key && tag) return `${key} src=${tag}`;
  return key || null;
}

function packCheckoutMetadata({ memberId, pack, signupSource, utmSource, utmMedium, utmCampaign }) {
  const metadata = {
    memberstack_id: memberId,
    pack_key: pack.pack_key,
    credits: String(pack.credits),
    kind: 'critique_pack'
  };
  const src = normalizeSignupSource(signupSource);
  if (src) metadata.signup_source = src;
  const us = normalizeUtm(utmSource);
  const um = normalizeUtm(utmMedium);
  const uc = normalizeUtm(utmCampaign);
  if (us) metadata.utm_source = us;
  if (um) metadata.utm_medium = um;
  if (uc) metadata.utm_campaign = uc;
  return metadata;
}

async function grantPackPurchase(sb, {
  accountId,
  sessionId,
  credits,
  unitPricePence,
  packKey,
  createdBy = 'stripe',
  signupSource = null
}) {
  const n = Number(credits);
  if (!accountId || !sessionId || !Number.isFinite(n) || n < 1) {
    throw new Error('pack grant requires account, session and credits');
  }
  const row = {
    account_id: accountId,
    delta: n,
    reason: 'pack_purchase',
    source_ref: sessionId,
    unit_price_pence: Number.isFinite(Number(unitPricePence)) ? Number(unitPricePence) : null,
    expires_at: packExpiresAt(),
    created_by: createdBy,
    note: packLedgerNote(packKey, signupSource)
  };
  const { data, error } = await sb.from('credit_ledger').insert(row).select('*').maybeSingle();
  if (error) {
    if (error.code === '23505' || String(error.message || '').includes('duplicate')) {
      const { data: existing } = await sb
        .from('credit_ledger')
        .select('*')
        .eq('reason', 'pack_purchase')
        .eq('source_ref', sessionId)
        .maybeSingle();
      return { row: existing, duplicate: true };
    }
    throw new Error(error.message);
  }
  return { row: data, duplicate: false };
}

async function grantPackFromCheckout(sb, session) {
  const md = session?.metadata || {};
  const packKey = md.pack_key;
  const memberId = md.memberstack_id || md.msMemberId;
  const credits = Number(md.credits);
  if (!packKey || !memberId || !Number.isFinite(credits)) {
    return { skipped: true, reason: 'missing_pack_metadata' };
  }
  const pack = await packByKey(sb, packKey);
  if (!pack) return { skipped: true, reason: 'unknown_pack' };
  const account = await ensureAccount(sb, { memberstackId: memberId, email: session.customer_email || null });
  const granted = await grantPackPurchase(sb, {
    accountId: account.id,
    sessionId: session.id,
    credits: pack.credits,
    unitPricePence: packPaidPence(session, pack.price_pence),
    packKey: pack.pack_key,
    signupSource: md.signup_source || md.src
  });
  let converted = null;
  if (isDemoMemberId(memberId)) {
    converted = await convertDemoOnPackPurchase(sb, memberId);
  }
  return { ...granted, converted };
}

function lineItemForPack(pack) {
  if (pack.stripe_price_id) return { price: pack.stripe_price_id, quantity: 1 };
  return {
    quantity: 1,
    price_data: {
      currency: 'gbp',
      unit_amount: pack.price_pence,
      product_data: {
        name: packProductName(pack.credits),
        description: PACK_TERMS
      }
    }
  };
}

async function createPackCheckoutSession(sb, {
  memberId,
  email,
  packKey,
  member = null,
  via = null,
  signupSource = null,
  utmSource = null,
  utmMedium = null,
  utmCampaign = null
}) {
  if (!memberId) {
    const err = new Error('Not signed in');
    err.code = 'NOT_SIGNED_IN';
    err.status = 401;
    throw err;
  }
  await syncPlanCacheIfNeeded(sb, memberId, member);
  const plan = await resolveMemberPlan(sb, memberId, email);
  const packRules = await packRulesFor(sb, plan.kind);
  assertCanBuyPacks(packRules, plan.kind);
  const pack = await packByKey(sb, packKey);
  if (!pack) {
    const err = new Error('Unknown pack');
    err.code = 'UNKNOWN_PACK';
    err.status = 400;
    throw err;
  }
  if (!pack.price_pence) {
    const err = new Error('Pack price missing from credit_plans');
    err.code = 'NO_PRICE';
    err.status = 500;
    throw err;
  }
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not configured');
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const ret = { audience: packCheckoutAudience(memberId, via), credits: pack.credits };
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: email || undefined,
    line_items: [lineItemForPack(pack)],
    allow_promotion_codes: true,
    success_url: packCheckoutReturnUrl('ok', ret),
    cancel_url: packCheckoutReturnUrl('cancelled', ret),
    metadata: packCheckoutMetadata({
      memberId,
      pack,
      signupSource: signupSource || (await lookupPendingSignupSource(sb, memberId)),
      utmSource,
      utmMedium,
      utmCampaign
    })
  });
  return { url: session.url, id: session.id, pack };
}

module.exports = {
  PACK_PREFIX,
  PACK_TERMS,
  packPaidPence,
  packCheckoutPayable,
  addCalendarMonths,
  packExpiresAt,
  pounds,
  packBadge,
  packProductName,
  packLedgerNote,
  packCheckoutMetadata,
  formatPack,
  listPackPlans,
  packByKey,
  annualOnlyError,
  assertCanBuyPacks,
  grantPackPurchase,
  grantPackFromCheckout,
  createPackCheckoutSession
};
