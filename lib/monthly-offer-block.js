const { PRICING } = require("./academy-pricing");
const { DASHBOARD_URL } = require("./site-urls");
const { buildPersonalMonthlyUrl } = require("./reengage-link");

function monthlyCheckoutUrl(memberId, email) {
  if (memberId && email) return buildPersonalMonthlyUrl(memberId, email);
  return `${DASHBOARD_URL}?plan=monthly`;
}

/** Flag-on CTA. Wording stays the live “Or monthly” box; only the URL is new. */
function buildMonthlyOfferBlock({ enabled, checkoutUrl }) {
  if (!enabled) return "";
  const url = checkoutUrl || `${DASHBOARD_URL}?plan=monthly`;
  return [
    "",
    `**Or monthly — £${PRICING.monthlyGbp} a month**`,
    "Cancel anytime · no code needed",
    "",
    `[**Start monthly**](${url})`
  ].join("\n");
}

module.exports = { monthlyCheckoutUrl, buildMonthlyOfferBlock };
