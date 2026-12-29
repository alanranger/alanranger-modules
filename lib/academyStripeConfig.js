const { PRICING, isAnnualPriceId, isMonthlyPriceId, isPaidPriceId } = require('./academy-pricing');

const ACADEMY_ANNUAL_PRICE_IDS = [PRICING.stripe.annualPriceId];
const ACADEMY_MONTHLY_PRICE_IDS = [PRICING.stripe.monthlyPriceId];
const ACADEMY_PAID_PRICE_IDS = [...ACADEMY_ANNUAL_PRICE_IDS, ...ACADEMY_MONTHLY_PRICE_IDS];

const ACADEMY_PRODUCT_IDS = [
  PRICING.stripe.monthlyProductId
];

const ACADEMY_INVOICE_KEYWORDS = [
  'academy annual',
  'academy annual membership',
  'academy monthly',
  'academy monthly membership',
  'academy membership',
  'annual membership',
  'alan ranger academy'
];

const matchesAcademyKeyword = (value) => {
  if (!value) return false;
  const normalized = String(value).toLowerCase();
  return ACADEMY_INVOICE_KEYWORDS.some((keyword) => normalized.includes(keyword));
};

function isAcademyInvoice(invoice) {
  if (!invoice.lines?.data) return false;
  return invoice.lines.data.some((line) => {
    const priceId = line.price?.id;
    if (priceId && ACADEMY_PAID_PRICE_IDS.includes(priceId)) return true;
    if (matchesAcademyKeyword(line.description)) return true;
    if (matchesAcademyKeyword(line.price?.nickname)) return true;
    return matchesAcademyKeyword(line.price?.product?.name);
  });
}

function isAcademyAnnualSubscription(subscription) {
  if (!subscription.items?.data) return false;
  return subscription.items.data.some((item) => {
    const priceId = item.price?.id;
    const isAnnual = item.price?.recurring?.interval === 'year';
    return priceId && isAnnual && ACADEMY_ANNUAL_PRICE_IDS.includes(priceId);
  });
}

function isAcademyMonthlySubscription(subscription) {
  if (!subscription.items?.data) return false;
  return subscription.items.data.some((item) => {
    const priceId = item.price?.id;
    const isMonth = item.price?.recurring?.interval === 'month';
    return priceId && isMonth && ACADEMY_MONTHLY_PRICE_IDS.includes(priceId);
  });
}

function isAcademyPaidSubscription(subscription) {
  return isAcademyAnnualSubscription(subscription) || isAcademyMonthlySubscription(subscription);
}

function getAcademyInvoicePlanKind(invoice) {
  const lines = invoice?.lines?.data || [];
  for (const line of lines) {
    const priceId = line.price?.id;
    if (priceId && ACADEMY_MONTHLY_PRICE_IDS.includes(priceId)) return 'monthly';
    if (priceId && ACADEMY_ANNUAL_PRICE_IDS.includes(priceId)) return 'annual';
  }
  const blob = JSON.stringify(lines).toLowerCase();
  if (blob.includes('monthly')) return 'monthly';
  return 'annual';
}

async function getAcademyAnnualListPrice(stripe) {
  try {
    const price = await stripe.prices.retrieve(ACADEMY_ANNUAL_PRICE_IDS[0]);
    return (price.unit_amount || 0) / 100;
  } catch (error) {
    console.warn('[academy-stripe-config] Failed to retrieve annual price, using default:', error.message);
    return PRICING.annualGbp;
  }
}

module.exports = {
  ACADEMY_ANNUAL_PRICE_IDS,
  ACADEMY_MONTHLY_PRICE_IDS,
  ACADEMY_PAID_PRICE_IDS,
  ACADEMY_PRODUCT_IDS,
  isAcademyInvoice,
  isAcademyAnnualSubscription,
  isAcademyMonthlySubscription,
  isAcademyPaidSubscription,
  getAcademyInvoicePlanKind,
  getAcademyAnnualListPrice,
  isAnnualPriceId,
  isMonthlyPriceId,
  isPaidPriceId
};
