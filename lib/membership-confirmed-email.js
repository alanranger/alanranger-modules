/**
 * Membership confirmed — sent on first invoice.paid for monthly/annual (Stripe webhook).
 */

const { STAGE_KEYS } = require('./emailTemplateDefaults');
const { renderStageEmail } = require('./emailTemplateRenderer');
const { sendLifecycleMail } = require('./sendLifecycleMail');
const { htmlFromMarkdown, plainTextFromMarkdown } = require('./emailHtml');
const { wrapHtml, bulletproofBtn } = require('./photo-critique/email-chrome');
const { logEmailEvent } = require('./emailEvents');
const { getStageByKey } = require('./emailStages');
const { PRICING, isProtectedAccount } = require('./academy-pricing');
const { DASHBOARD_URL } = require('./lifecycleEmailConfig');

const STAGE_KEY = STAGE_KEYS.MEMBERSHIP_CONFIRMED;

function formatRenewalDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London',
  });
}

function mergeVarsForPlan(planKind, { firstName, renewalAt } = {}) {
  const monthly = planKind === 'monthly';
  return {
    firstName: firstName || 'there',
    planLabel: monthly ? 'Monthly' : 'Annual',
    planPriceGbp: monthly ? String(PRICING.monthlyGbp) : String(PRICING.annualGbp),
    billingInterval: monthly ? 'month' : 'year',
    renewalDate: formatRenewalDate(renewalAt),
    critiquesLine: monthly
      ? '1 coached photo critique each month (resets on the 1st)'
      : '2 coached photo critiques each month (resets on the 1st)',
    cancelAnytime: monthly ? ' — cancel anytime' : '',
    monthlyPriceGbp: String(PRICING.monthlyGbp),
    annualPriceGbp: String(PRICING.annualGbp),
    dashboardUrl: DASHBOARD_URL,
  };
}

function brandedMembershipHtml(subject, bodyMd, dashboardUrl) {
  const inner = htmlFromMarkdown(bodyMd) + bulletproofBtn(dashboardUrl, 'Open your dashboard', true);
  return wrapHtml(subject, inner);
}

async function alreadySent(supabase, memberId, stripeSubscriptionId) {
  const detail = stripeSubscriptionId || 'unknown';
  const { data } = await supabase
    .from('academy_email_events')
    .select('id')
    .eq('member_id', memberId)
    .eq('stage_key', STAGE_KEY)
    .eq('event_detail', detail)
    .eq('status', 'sent')
    .limit(1)
    .maybeSingle();
  return Boolean(data?.id);
}

async function sendMembershipConfirmedEmail(supabase, opts) {
  const {
    memberId,
    email,
    planKind,
    renewalAt,
    stripeSubscriptionId,
    firstName,
    dryRun = false,
    force = false,
  } = opts;
  if (!memberId || !email || (planKind !== 'monthly' && planKind !== 'annual')) {
    return { sent: false, reason: 'invalid_args' };
  }
  if (!force && isProtectedAccount({ email, memberId })) {
    return { sent: false, reason: 'internal_test_account' };
  }
  const stage = getStageByKey(STAGE_KEY);
  if (!force && (!stage || !stage.enabled)) {
    return { sent: false, reason: 'stage_disabled' };
  }
  if (!force && (await alreadySent(supabase, memberId, stripeSubscriptionId))) {
    return { sent: false, reason: 'duplicate' };
  }
  const vars = mergeVarsForPlan(planKind, { firstName, renewalAt });
  const rendered = await renderStageEmail(supabase, STAGE_KEY, vars);
  if (!rendered) return { sent: false, reason: 'render_failed' };

  const html = brandedMembershipHtml(rendered.subject, rendered.body, vars.dashboardUrl);
  const text = plainTextFromMarkdown(rendered.body);

  if (dryRun) {
    return { sent: false, dryRun: true, subject: rendered.subject, body: rendered.body, html, text, vars };
  }

  const live = Boolean(stage?.enabled) && !force;
  const mail = await sendLifecycleMail({
    to: email,
    subject: rendered.subject,
    bodyMd: rendered.body,
    html,
    text,
    memberId,
    source: STAGE_KEY,
    live_enabled: live,
    test_recipient: live ? undefined : email,
    bcc: live ? undefined : null,
  });
  if (mail?.suppressed) {
    return { sent: false, reason: mail.reason || 'internal_test_account' };
  }

  await logEmailEvent(supabase, {
    member_id: memberId,
    email,
    stage_key: STAGE_KEY,
    status: 'sent',
    messageId: mail.messageId,
    subject: rendered.subject,
    dryRun: false,
    eventDetail: stripeSubscriptionId || planKind,
    deliveryStatus: mail.deliveryStatus || 'smtp_accepted',
  });

  return {
    sent: true,
    messageId: mail.messageId,
    subject: live ? rendered.subject : `[TEST] ${rendered.subject.replace(/^\[TEST\]\s*/, '')}`,
    body: rendered.body,
    html,
    text,
  };
}

module.exports = {
  STAGE_KEY,
  mergeVarsForPlan,
  formatRenewalDate,
  brandedMembershipHtml,
  sendMembershipConfirmedEmail,
};
