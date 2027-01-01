/**
 * Shared REWIND20 merge vars for day-plus-20/30/60/90 win-back templates.
 */

const { buildMemberEmailSnapshot } = require("./member-email-snapshot");
const { getFoundationModuleMeta } = require("./foundation-module-meta");
const { FOUNDATION_MODULE_PATHS } = require("./academy-module-paths");
const {
  DASHBOARD_URL,
  WINDOW_DAYS,
  buildPersonalUpgradeUrl,
  buildUnsubUrl,
  formatCouponExpiryDate,
} = require("./reengage-link");
const { buildMonthlyOfferBlock, monthlyCheckoutUrl } = require("./monthly-offer-block");

const { PRICING } = require("./academy-pricing");
const { readMonthlyOfferEnabled } = require("./academy-monthly-offer");
const { couponForLifecycleStage } = require("./lifecycle-stage-coupon");

const REWIND_CAMPAIGN = Object.freeze({
  windowDays: WINDOW_DAYS,
  annualPriceGbp: PRICING.annualGbp,
  discountGbp: PRICING.rewindDiscountGbp,
  discountedPriceGbp: PRICING.rewindFirstYearGbp,
  couponCode: couponForLifecycleStage("day-plus-20"),
});

function firstNameFromMember(member) {
  return (member?.name || "").split(/\s+/)[0] || "there";
}

async function buildWinbackMergeVars(supabase, opts) {
  const {
    memberId,
    member,
    sendAtMs = Date.now(),
    unsubUrl,
    daysLapsed = null,
  } = opts;
  const email = member?.email || "";
  const upgradeUrl = buildPersonalUpgradeUrl(memberId, email, null, REWIND_CAMPAIGN.couponCode);
  const fallbackMeta = getFoundationModuleMeta(FOUNDATION_MODULE_PATHS[0]);
  let snapshot = null;
  if (supabase && memberId) {
    try {
      snapshot = await buildMemberEmailSnapshot(supabase, memberId, sendAtMs);
    } catch (err) {
      console.warn("[winback-email-vars] snapshot failed:", err.message);
    }
  }
  let monthlyOfferEnabled = false;
  if (supabase) {
    try {
      monthlyOfferEnabled = await readMonthlyOfferEnabled(supabase);
    } catch (_err) {
      monthlyOfferEnabled = false;
    }
  }
  const monthlyUrl = monthlyCheckoutUrl(memberId, email);
  const monthlyOfferBlock = buildMonthlyOfferBlock({
    enabled: monthlyOfferEnabled,
    checkoutUrl: monthlyUrl,
  });
  return {
    firstName: firstNameFromMember(member),
    fullName: member?.name || "there",
    upgradeUrl,
    dashboardUrl: DASHBOARD_URL,
    monthlyCheckoutUrl: monthlyUrl,
    unsubUrl: unsubUrl || "",
    daysLapsed,
    annualPriceGbp: REWIND_CAMPAIGN.annualPriceGbp,
    save20PriceGbp: REWIND_CAMPAIGN.discountedPriceGbp,
    save20DiscountGbp: REWIND_CAMPAIGN.discountGbp,
    couponCode: REWIND_CAMPAIGN.couponCode,
    couponExpiryDate: formatCouponExpiryDate(sendAtMs, REWIND_CAMPAIGN.windowDays),
    modulesOpened: snapshot?.modulesOpened ?? 0,
    modulesToNextBadge: snapshot?.modulesToNextBadge ?? 0,
    examsToNextBadge: snapshot?.examsToNextBadge ?? 0,
    activeDaysToNextBadge: snapshot?.activeDaysToNextBadge ?? 0,
    nextBadge: snapshot?.nextBadge || "Foundation",
    badgeGapPhrase: snapshot?.badgeGapPhrase,
    currentBadge: snapshot?.currentBadgeLabel,
    nextModuleLabel: snapshot?.nextModuleLabel || fallbackMeta.label,
    activityBlock: snapshot?.activityBlock || "",
    monthlyGbp: PRICING.monthlyGbp,
    monthlyOfferBlock,
  };
}

module.exports = {
  REWIND_CAMPAIGN,
  buildWinbackMergeVars,
};
