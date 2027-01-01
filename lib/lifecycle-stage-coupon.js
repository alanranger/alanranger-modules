/**
 * Coupon signed into the annual reengage-checkout token.
 * Monthly links never carry a coupon.
 */
const { buildPersonalUpgradeUrl, buildPersonalMonthlyUrl } = require("./reengage-link");

function couponForLifecycleStage(stageKey) {
  if (stageKey === "day-plus-7") return "SAVE20";
  if (
    stageKey === "day-plus-20"
    || stageKey === "day-plus-30"
    || stageKey === "day-plus-60"
    || stageKey === "day-plus-90"
  ) {
    return "REWIND20";
  }
  return null;
}

function annualReengageUrl(memberId, email, stageKey) {
  return buildPersonalUpgradeUrl(memberId, email, null, couponForLifecycleStage(stageKey));
}

function monthlyReengageUrl(memberId, email) {
  return buildPersonalMonthlyUrl(memberId, email);
}

module.exports = {
  couponForLifecycleStage,
  annualReengageUrl,
  monthlyReengageUrl,
};
