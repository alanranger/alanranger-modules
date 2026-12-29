/**
 * Send the 7 lifecycle stages to marketing@ using the same URL builders cron uses
 * and shipped defaults (not live DB bodies). One [TEST] prefix. No BCC. No DB writes.
 */
import { createRequire } from 'module';
import path from 'node:path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dropboxEnv = path.join(
  'G:/Dropbox/alan ranger photography/Website Code/Academy/alanranger-academy-assesment',
  '.env.local'
);
require('dotenv').config({ path: path.join(root, '.env.local') });
require('dotenv').config({ path: dropboxEnv });

const { getDefault, renderTemplate } = require('../lib/emailTemplateDefaults.js');
const { enrichRenderVars } = require('../lib/emailMergeVars.js');
const { sendLifecycleMail } = require('../lib/sendLifecycleMail.js');
const { htmlFromMarkdown } = require('../lib/emailHtml.js');
const { buildWinbackMergeVars } = require('../lib/winback-email-vars.js');
const { decodeReengageTokenPayload } = require('../lib/reengage-link.js');
const {
  couponForLifecycleStage,
  annualReengageUrl,
  monthlyReengageUrl
} = require('../lib/lifecycle-stage-coupon.js');
const { generateUnsubToken, buildUnsubUrl } = require('../lib/reengage-link.js');

const TO = 'marketing@alanranger.com';
const MEMBER_ID = 'mem_cmq3x4dvo1qfv0sm198273u50';
const TRIAL_END_ISO = '2027-01-05T12:00:00.000Z';
const STAGES = [
  'day-minus-7',
  'day-minus-1',
  'day-plus-7',
  'day-plus-20',
  'day-plus-30',
  'day-plus-60',
  'day-plus-90'
];

function expiryDateStr() {
  return new Date(TRIAL_END_ISO).toLocaleDateString('en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Europe/London'
  });
}

function hrefs(md) {
  const out = [];
  const re = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
  let m;
  while ((m = re.exec(md))) out.push({ text: m[1], url: m[2] });
  return out;
}

function tokenFromUrl(url) {
  try {
    return new URL(url).searchParams.get('t') || '';
  } catch {
    return '';
  }
}

function decodeCoupon(url) {
  const payload = decodeReengageTokenPayload(tokenFromUrl(url));
  return {
    coupon: payload?.c || null,
    plan: /plan=monthly/.test(url) ? 'monthly' : 'annual',
    mid: payload?.mid || null
  };
}

async function trialVars(stageKey, upgradeUrl, monthlyUrl) {
  const daysUntil = stageKey === 'day-minus-7' ? 7 : stageKey === 'day-minus-1' ? 1 : -7;
  return enrichRenderVars({
    firstName: 'Alan',
    fullName: 'Alan Ranger',
    expiryDate: expiryDateStr(),
    upgradeUrl,
    monthlyCheckoutUrl: monthlyUrl,
    dashboardUrl: 'https://www.alanranger.com/academy/dashboard',
    monthlyGbp: '8.99',
    annualPriceGbp: '79',
    save20PriceGbp: '59',
    save20DiscountGbp: '20',
    couponCode: couponForLifecycleStage(stageKey) || '',
    daysUntilExpiry: daysUntil,
    daysLeft: stageKey === 'day-plus-7' ? 7 : 0,
    daysWord: 'days',
    daysLeftPhrase: stageKey === 'day-plus-7' ? '**7 days**' : '',
    modulesOpened: 4,
    badgeGapPhrase: '2 modules',
    nextBadge: 'Foundation',
    nextModuleLabel: '#01 · Exposure (Foundation)',
    monthlyOfferBlock: ''
  });
}

async function rewindVars(stageKey, upgradeUrl, monthlyUrl, unsubUrl) {
  const daysLapsed = Number(stageKey.replace('day-plus-', ''));
  const vars = await buildWinbackMergeVars(null, {
    memberId: MEMBER_ID,
    member: { name: 'Alan Ranger', email: TO },
    sendAtMs: Date.now(),
    unsubUrl,
    daysLapsed
  });
  vars.upgradeUrl = upgradeUrl;
  vars.monthlyCheckoutUrl = monthlyUrl;
  return enrichRenderVars(vars);
}

const results = [];
for (const stageKey of STAGES) {
  const upgradeUrl = annualReengageUrl(MEMBER_ID, TO, stageKey);
  const monthlyUrl = monthlyReengageUrl(MEMBER_ID, TO);
  const unsubUrl = buildUnsubUrl(generateUnsubToken());
  const isRewind = /^day-plus-(20|30|60|90)$/.test(stageKey);
  const vars = isRewind
    ? await rewindVars(stageKey, upgradeUrl, monthlyUrl, unsubUrl)
    : await trialVars(stageKey, upgradeUrl, monthlyUrl);
  const def = getDefault(stageKey);
  const subject = renderTemplate(def.subject, vars);
  const body = renderTemplate(def.body_md, vars);
  if (/2026/.test(body) && /January/.test(body)) {
    throw new Error(`${stageKey} body still has 2026 in a January date`);
  }
  const annualDecoded = decodeCoupon(upgradeUrl);
  const monthlyDecoded = decodeCoupon(monthlyUrl);
  const info = await sendLifecycleMail({
    to: TO,
    subject,
    bodyMd: body,
    html: htmlFromMarkdown(body),
    bcc: '',
    test_recipient: TO,
    live_enabled: false,
    listUnsubscribeUrl: isRewind ? unsubUrl : undefined,
    confirmMailbox: false
  });
  const row = {
    stage: stageKey,
    messageId: info.messageId,
    deliveryStatus: info.deliveryStatus,
    accepted: info.accepted,
    bcc: null,
    expiryDate: vars.expiryDate || expiryDateStr(),
    annual: {
      coupon: annualDecoded.coupon,
      plan: annualDecoded.plan,
      expectedCoupon: couponForLifecycleStage(stageKey),
      urlHost: new URL(upgradeUrl).pathname
    },
    monthly: {
      coupon: monthlyDecoded.coupon,
      plan: monthlyDecoded.plan,
      expectedCoupon: null
    },
    hrefs: hrefs(body).map((h) => h.text)
  };
  results.push(row);
  console.log(JSON.stringify(row));
}
