/**
 * Single source of Academy plan IDs, prices, and labels.
 * Snippets, emails, webhooks, and reports must read from here.
 */

const PRICING = Object.freeze({
  annualGbp: 79,
  annualPerMonthEquiv: 6.58,
  savePct: 27,
  monthlyGbp: 8.99,
  rewindDiscountGbp: 20,
  rewindFirstYearGbp: 59,
  trialDays: 14,
  memberstack: Object.freeze({
    appId: 'app_cmjlwl7re00440stg3ri2dud8',
    trialPlanId: 'pln_academy-trial-30-days--wb7v0hbh',
    trialPriceId: 'prc_30-day-free-trial-mg18p0u9z',
    annualPlanId: 'pln_academy-annual-membership-h57x0h8g',
    annualPriceId: 'prc_annual-membership-jj7y0h89',
    annualPriceWithTrialId: 'prc_annual-membership-with-30-day-trial-881h0iui',
    monthlyPlanId: 'pln_academy-monthly-membership-m45qt0c1z',
    monthlyPriceId: 'prc_monthly-membership-pdb5q02bj'
  }),
  stripe: Object.freeze({
    annualPriceId: 'price_1Sie474mPKLoo2btIfTbxoxk',
    monthlyPriceId: 'price_1Us0Hu4mPKLoo2btvqp0l6IL',
    monthlyProductId: 'prod_Vtntv6jvJegXHc'
  }),
  credits: Object.freeze({
    annual: 2,
    monthly: 1,
    trial: 1
  }),
  labels: Object.freeze({
    annual: 'Annual member',
    monthly: 'Monthly member',
    trial: 'Trial member'
  })
});

const PROTECTED_EMAILS = new Set(['ruby@alanranger.com']);

/** Alan / team test accounts counted by member_id (not domain email rules). Keep in sync with AI GEO Audit `lib/academy-internal-accounts.js`. */
const INTERNAL_MEMBER_IDS = new Set([
  'mem_cmjyljfkm0hxg0sntegon6ghi', // Hotmail annual test (Stripe cus_Tj0y2DPk0YYUzU)
]);

function isInternalAcademyEmail(email) {
  const e = String(email || '').toLowerCase();
  if (!e) return false;
  if (e === 'info@alanranger.com' || e === 'marketing@alanranger.com' || e === 'ruby@alanranger.com') {
    return true;
  }
  return /^marketing\+.+\@alanranger\.com$/.test(e);
}

function isProtectedAccount({ email, memberId } = {}) {
  const id = String(memberId || '');
  if (INTERNAL_MEMBER_IDS.has(id)) return true;
  if (id.startsWith('demo_')) return true;
  if (isInternalAcademyEmail(email)) return true;
  return PROTECTED_EMAILS.has(String(email || '').toLowerCase());
}

function kindFromIds(planId, priceId) {
  const p = String(planId || '');
  const r = String(priceId || '');
  const ms = PRICING.memberstack;
  const st = PRICING.stripe;
  if (p === ms.trialPlanId || r === ms.trialPriceId) return 'trial';
  if (
    p === ms.annualPlanId
    || r === ms.annualPriceId
    || r === ms.annualPriceWithTrialId
    || r === st.annualPriceId
  ) return 'annual';
  if (p === ms.monthlyPlanId || r === ms.monthlyPriceId || r === st.monthlyPriceId) return 'monthly';
  return null;
}

function connectionIds(conn) {
  return {
    planId: conn?.planId || conn?.id || null,
    priceId: conn?.payment?.priceId || conn?.priceId || null,
    status: String(conn?.status || '').toUpperCase()
  };
}

function isLiveStatus(status) {
  const s = String(status || '').toUpperCase();
  return s === 'ACTIVE' || s === 'TRIALING';
}

function classifyConnections(connections, { email, memberId } = {}) {
  const empty = {
    plan_type: null,
    double_plan: false,
    kinds: []
  };
  if (isProtectedAccount({ email, memberId })) return { ...empty, protected: true };
  const list = Array.isArray(connections) ? connections : [];
  const kinds = [];
  for (const conn of list) {
    const ids = connectionIds(conn);
    if (!isLiveStatus(ids.status) && conn?.active === false) continue;
    if (['CANCELED', 'CANCELLED', 'EXPIRED', 'ENDED'].includes(ids.status)) continue;
    const kind = kindFromIds(ids.planId, ids.priceId);
    if (kind && !kinds.includes(kind)) kinds.push(kind);
  }
  const double_plan = kinds.includes('annual') && kinds.includes('monthly');
  let plan_type = null;
  if (kinds.includes('annual')) plan_type = 'annual';
  else if (kinds.includes('monthly')) plan_type = 'monthly';
  else if (kinds.includes('trial')) plan_type = 'trial';
  return { plan_type, double_plan, kinds, protected: false };
}

function pickPreferredConnection(connections, classed) {
  const list = Array.isArray(connections) ? connections : [];
  const want = classed && classed.plan_type;
  if (want) {
    const match = list.find((conn) => {
      const ids = connectionIds(conn);
      if (conn?.active === false) return false;
      if (['CANCELED', 'CANCELLED', 'EXPIRED', 'ENDED'].includes(ids.status)) return false;
      return kindFromIds(ids.planId, ids.priceId) === want;
    });
    if (match) return match;
  }
  return list.find((p) => {
    const s = String(p.status || '').toLowerCase();
    return s === 'active' || s === 'trialing';
  }) || list[0] || null;
}

function isAnnualPriceId(id) {
  return kindFromIds('', id) === 'annual' || kindFromIds(id, '') === 'annual';
}

function isMonthlyPriceId(id) {
  return kindFromIds('', id) === 'monthly' || kindFromIds(id, '') === 'monthly';
}

function isPaidPriceId(id) {
  const k = kindFromIds('', id) || kindFromIds(id, '');
  return k === 'annual' || k === 'monthly';
}

function publicPricingPayload(monthlyOfferEnabled) {
  return {
    monthly_offer_enabled: !!monthlyOfferEnabled,
    trial: {
      days: PRICING.trialDays,
      gbp: 0,
      critiques: PRICING.credits.trial,
      planId: PRICING.memberstack.trialPlanId,
      priceId: PRICING.memberstack.trialPriceId
    },
    annual: {
      gbp: PRICING.annualGbp,
      perMonthEquiv: PRICING.annualPerMonthEquiv,
      savePct: PRICING.savePct,
      critiques: PRICING.credits.annual,
      label: PRICING.labels.annual,
      planId: PRICING.memberstack.annualPlanId,
      priceId: PRICING.memberstack.annualPriceId,
      stripePriceId: PRICING.stripe.annualPriceId
    },
    monthly: {
      gbp: PRICING.monthlyGbp,
      critiques: PRICING.credits.monthly,
      label: PRICING.labels.monthly,
      planId: PRICING.memberstack.monthlyPlanId,
      priceId: PRICING.memberstack.monthlyPriceId,
      stripePriceId: PRICING.stripe.monthlyPriceId
    },
    rewind: {
      code: 'REWIND20',
      discountGbp: PRICING.rewindDiscountGbp,
      firstYearGbp: PRICING.rewindFirstYearGbp,
      annualOnly: true
    }
  };
}

module.exports = {
  PRICING,
  INTERNAL_MEMBER_IDS,
  isInternalAcademyEmail,
  isProtectedAccount,
  kindFromIds,
  classifyConnections,
  pickPreferredConnection,
  isAnnualPriceId,
  isMonthlyPriceId,
  isPaidPriceId,
  publicPricingPayload
};
