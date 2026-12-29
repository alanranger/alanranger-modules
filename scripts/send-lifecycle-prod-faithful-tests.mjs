/**
 * Send lifecycle [TEST] emails to marketing@ — production-faithful URLs + shipped defaults.
 * Two member profiles (0 vs 4 modules opened). Stage-appropriate REWIND send dates.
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

const { createClient } = require('@supabase/supabase-js');
const { getDefault, renderTemplate } = require('../lib/emailTemplateDefaults.js');
const { enrichRenderVars } = require('../lib/emailMergeVars.js');
const { sendLifecycleMail } = require('../lib/sendLifecycleMail.js');
const { htmlFromMarkdown } = require('../lib/emailHtml.js');
const { buildWinbackMergeVars } = require('../lib/winback-email-vars.js');
const { decodeReengageTokenPayload, formatCouponExpiryDate } = require('../lib/reengage-link.js');
const {
  couponForLifecycleStage,
  annualReengageUrl,
  monthlyReengageUrl
} = require('../lib/lifecycle-stage-coupon.js');
const { generateUnsubToken, buildUnsubUrl } = require('../lib/reengage-link.js');
const { buildMemberEmailSnapshot } = require('../lib/member-email-snapshot.js');
const { getFoundationModuleMeta } = require('../lib/foundation-module-meta.js');
const { FOUNDATION_MODULE_PATHS } = require('../lib/academy-module-paths.js');

const TO = 'marketing@alanranger.com';
const DAY_MS = 86400000;
const TRIAL_END_ISO = '2027-01-05T12:00:00.000Z';
const MEMBER_FOUR = 'mem_cmq3x4dvo1qfv0sm198273u50';
const STAGES = [
  'day-minus-7',
  'day-minus-1',
  'day-plus-7',
  'day-plus-20',
  'day-plus-30',
  'day-plus-60',
  'day-plus-90'
];

const supabase =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    : null;

function expiryDateStr() {
  return new Date(TRIAL_END_ISO).toLocaleDateString('en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Europe/London'
  });
}

function rewindSendAtMs(daysLapsed) {
  return new Date(TRIAL_END_ISO).getTime() + daysLapsed * DAY_MS;
}

function trialSendAtMs(stageKey) {
  const trialEnd = new Date(TRIAL_END_ISO).getTime();
  if (stageKey === 'day-minus-7') return trialEnd - 7 * DAY_MS;
  if (stageKey === 'day-minus-1') return trialEnd - DAY_MS;
  if (stageKey === 'day-plus-7') return trialEnd + 7 * DAY_MS;
  return trialEnd;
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

function extractPsClose(body) {
  const m = body.match(/P\.S\.[^\n]*closes[^\n]*/i);
  return m ? m[0].trim() : '';
}

function progressSnippet(body) {
  const line = body.split('\n').find((l) => /module|hadn't opened/i.test(l)) || '';
  return line.trim();
}

async function resolveZeroModuleMemberId() {
  if (!supabase) return null;
  const { data } = await supabase
    .from('ms_members_cache')
    .select('member_id, raw')
    .limit(500);
  for (const row of data || []) {
    const opened = row.raw?.json?.arAcademy?.modules?.opened || {};
    const keys = Object.keys(opened).filter(Boolean);
    if (keys.length === 0) return row.member_id;
  }
  return null;
}

async function trialVars(stageKey, memberId, upgradeUrl, monthlyUrl, profileLabel) {
  const sendAtMs = trialSendAtMs(stageKey);
  const fallbackMeta = getFoundationModuleMeta(FOUNDATION_MODULE_PATHS[0]);
  let snapshot = null;
  if (supabase && memberId) {
    try {
      snapshot = await buildMemberEmailSnapshot(supabase, memberId, sendAtMs);
    } catch (err) {
      console.warn('[lifecycle-test] snapshot failed:', err.message);
    }
  }
  const daysUntil = stageKey === 'day-minus-7' ? 7 : stageKey === 'day-minus-1' ? 1 : -7;
  const daysLeft = stageKey === 'day-plus-7' ? 7 : 0;
  const base = {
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
    daysLeft,
    daysWord: 'days',
    daysLeftPhrase: stageKey === 'day-plus-7' ? '**7 days**' : '',
    modulesOpened: snapshot?.modulesOpened ?? 4,
    modulesToNextBadge: snapshot?.modulesToNextBadge ?? 2,
    examsToNextBadge: snapshot?.examsToNextBadge ?? 0,
    activeDaysToNextBadge: snapshot?.activeDaysToNextBadge ?? 1,
    badgeGapPhrase: snapshot?.badgeGapPhrase,
    nextBadge: snapshot?.nextBadge || 'Foundation',
    nextModuleLabel: snapshot?.nextModuleLabel || fallbackMeta.label,
    monthlyOfferBlock: '',
    stageKey,
    profileLabel
  };
  if (profileLabel === 'zero') {
    base.modulesOpened = 0;
    base.modulesToNextBadge = 3;
    base.activeDaysToNextBadge = 3;
    base.badgeGapPhrase = '3 modules and 3 more active days';
    base.nextModuleLabel = fallbackMeta.label;
  }
  return enrichRenderVars(base);
}

async function rewindVars(stageKey, memberId, upgradeUrl, monthlyUrl, unsubUrl, profileLabel) {
  const daysLapsed = Number(stageKey.replace('day-plus-', ''));
  const sendAtMs = rewindSendAtMs(daysLapsed);
  const vars = await buildWinbackMergeVars(supabase, {
    memberId,
    member: { name: 'Alan Ranger', email: TO },
    sendAtMs,
    unsubUrl,
    daysLapsed
  });
  const fallbackMeta = getFoundationModuleMeta(FOUNDATION_MODULE_PATHS[0]);
  if (profileLabel === 'zero') {
    vars.modulesOpened = 0;
    vars.modulesToNextBadge = 3;
    vars.activeDaysToNextBadge = 3;
    vars.badgeGapPhrase = '3 modules and 3 more active days';
    vars.nextModuleLabel = fallbackMeta.label;
  } else if (!supabase || (Number(vars.modulesOpened) || 0) < 1) {
    vars.modulesOpened = 4;
    vars.modulesToNextBadge = 2;
    vars.activeDaysToNextBadge = 1;
    vars.badgeGapPhrase = '2 modules and 1 more active day';
    vars.nextModuleLabel = vars.nextModuleLabel || fallbackMeta.label;
  }
  vars.upgradeUrl = upgradeUrl;
  vars.monthlyCheckoutUrl = monthlyUrl;
  vars.stageKey = stageKey;
  vars.profileLabel = profileLabel;
  vars.couponExpiryDate = formatCouponExpiryDate(sendAtMs, 7);
  return enrichRenderVars(vars);
}

const zeroMemberId = (await resolveZeroModuleMemberId()) || MEMBER_FOUR;
const profiles = [
  { label: 'zero', memberId: zeroMemberId, subjectTag: '0-mods' },
  { label: 'four', memberId: MEMBER_FOUR, subjectTag: '4-mods' }
];

const results = [];
for (const profile of profiles) {
  for (const stageKey of STAGES) {
    const upgradeUrl = annualReengageUrl(profile.memberId, TO, stageKey);
    const monthlyUrl = monthlyReengageUrl(profile.memberId, TO);
    const unsubUrl = buildUnsubUrl(generateUnsubToken());
    const isRewind = /^day-plus-(20|30|60|90)$/.test(stageKey);
    const vars = isRewind
      ? await rewindVars(stageKey, profile.memberId, upgradeUrl, monthlyUrl, unsubUrl, profile.label)
      : await trialVars(stageKey, profile.memberId, upgradeUrl, monthlyUrl, profile.label);
    const def = getDefault(stageKey);
    const subject = `[TEST ${profile.subjectTag}] ${renderTemplate(def.subject, vars)}`;
    const body = renderTemplate(def.body_md, vars);
    if (/2026/.test(body) && /January/.test(body)) {
      throw new Error(`${stageKey} body still has 2026 in a January date`);
    }
    if (/0 modules/.test(body) && /single step/i.test(body)) {
      throw new Error(`${stageKey} ${profile.label}: still has 0 modules + single step`);
    }
    if (!/plan=monthly/.test(body) || !/£8\.99/.test(body)) {
      throw new Error(`${stageKey} ${profile.label}: missing monthly option`);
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
      profile: profile.label,
      memberId: profile.memberId,
      stage: stageKey,
      messageId: info.messageId,
      deliveryStatus: info.deliveryStatus,
      modulesShown: vars.modulesOpened,
      progressLine: progressSnippet(body),
      psClose: extractPsClose(body),
      couponExpiryDate: vars.couponExpiryDate || null,
      annual: {
        coupon: annualDecoded.coupon,
        expectedCoupon: couponForLifecycleStage(stageKey)
      },
      monthly: { coupon: monthlyDecoded.coupon }
    };
    results.push(row);
    console.log(JSON.stringify(row));
  }
}

console.log(JSON.stringify({ summary: { sent: results.length, zeroMemberId } }, null, 2));