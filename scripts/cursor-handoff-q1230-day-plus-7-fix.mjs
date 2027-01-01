/**
 * Fix day-plus-7 live template + send [TEST 0-mods DB] and [TEST 4-mods DB].
 * Usage: node scripts/cursor-handoff-q1230-day-plus-7-fix.mjs [--send-only]
 */
import { createRequire } from 'module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const academyRoot =
  'G:/Dropbox/alan ranger photography/Website Code/Academy/alanranger-academy-assesment';

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    process.env[m[1]] = v.replace(/\\n/g, '\n');
  }
}

loadEnvFile(path.join(academyRoot, '.env.vercel.tmp'));
loadEnvFile(path.join(academyRoot, '.env.local'));

const { createClient } = require('@supabase/supabase-js');
const { getDefault } = require('../lib/emailTemplateDefaults.js');
const { renderStageEmail } = require('../lib/emailTemplateRenderer.js');
const { sendLifecycleMail } = require('../lib/sendLifecycleMail.js');
const { htmlFromMarkdown } = require('../lib/emailHtml.js');
const {
  annualReengageUrl,
  monthlyReengageUrl,
} = require('../lib/lifecycle-stage-coupon.js');
const { couponForLifecycleStage } = require('../lib/lifecycle-stage-coupon.js');
const { enrichRenderVars } = require('../lib/emailMergeVars.js');

const STAGE = 'day-plus-7';
const BACKUP_PATH =
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/backup-academy_email_templates-2026-12-30-day-plus-7.json';
const UPDATED_BY = 'cursor-handoff-q1230-day-plus-7-fix';
const TO = 'marketing@alanranger.com';
const MEMBER_FOUR = 'mem_cmq3x4dvo1qfv0sm198273u50';
const TRIAL_END_ISO = '2027-01-05T12:00:00.000Z';
const DAY_MS = 86400000;

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing Supabase env');
  process.exit(1);
}
const supabase = createClient(url, key);

function expiryDateStr() {
  return new Date(TRIAL_END_ISO).toLocaleDateString('en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Europe/London',
  });
}

function trialSendAtMs() {
  return new Date(TRIAL_END_ISO).getTime() + 7 * DAY_MS;
}

async function backupAndPatchDayPlus7() {
  const { data: row, error } = await supabase
    .from('academy_email_templates')
    .select('stage_key, subject, preheader, body_md, updated_at, updated_by')
    .eq('stage_key', STAGE)
    .single();
  if (error) throw error;

  const backup = {
    backed_up_at: new Date().toISOString(),
    updated_by_tag: UPDATED_BY,
    rows: [row],
  };
  fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
  fs.writeFileSync(BACKUP_PATH, JSON.stringify(backup, null, 2), 'utf8');

  const def = getDefault(STAGE);
  const now = new Date().toISOString();
  const { error: upErr } = await supabase
    .from('academy_email_templates')
    .update({
      body_md: def.body_md,
      updated_at: now,
      updated_by: UPDATED_BY,
    })
    .eq('stage_key', STAGE);
  if (upErr) throw upErr;

  const { data: after, error: readErr } = await supabase
    .from('academy_email_templates')
    .select('stage_key, updated_at, body_md')
    .eq('stage_key', STAGE)
    .single();
  if (readErr) throw readErr;

  const body = after.body_md || '';
  const progressSnippet = body.split('{{lifecycleProgressBlock}}')[1]?.slice(0, 80) || '';
  return {
    backupPath: BACKUP_PATH,
    readback: {
      stage_key: after.stage_key,
      updated_at: after.updated_at,
      after_placeholder: progressSnippet,
      has_duplicate_underway: /well underway.*well underway/i.test(
        body.replace('{{lifecycleProgressBlock}}', 'PLACEHOLDER')
      ),
    },
  };
}

function buildVars(modulesOpened) {
  const badgeGapPhrase =
    modulesOpened >= 19
      ? '2 composition modules, 5 foundation exams and 3 composition exams'
      : '2 modules and 1 more active day';
  return enrichRenderVars({
    firstName: 'Alan',
    fullName: 'Alan Ranger',
    expiryDate: expiryDateStr(),
    upgradeUrl: annualReengageUrl(MEMBER_FOUR, TO, STAGE),
    monthlyCheckoutUrl: monthlyReengageUrl(MEMBER_FOUR, TO),
    dashboardUrl: 'https://www.alanranger.com/academy/dashboard',
    monthlyGbp: '8.99',
    annualPriceGbp: '79',
    save20PriceGbp: '59',
    save20DiscountGbp: '20',
    couponCode: couponForLifecycleStage(STAGE),
    daysUntilExpiry: -7,
    daysLeft: 7,
    daysWord: 'days',
    daysLeftPhrase: '**7 days**',
    modulesOpened,
    modulesToNextBadge: 2,
    examsToNextBadge: 0,
    activeDaysToNextBadge: 1,
    badgeGapPhrase,
    nextBadge: modulesOpened >= 19 ? 'Practitioner' : 'Foundation',
    nextModuleLabel: '#01 · Exposure (Foundation)',
    monthlyOfferBlock: '',
    stageKey: STAGE,
    sendAtMs: trialSendAtMs(),
  });
}

async function sendTests() {
  const sends = [];
  for (const [label, mods] of [
    ['0-mods', 0],
    ['4-mods', 4],
  ]) {
    const vars = buildVars(mods);
    const rendered = await renderStageEmail(supabase, STAGE, vars);
    if (!rendered?.is_overridden) {
      throw new Error('expected DB override for day-plus-7');
    }
  if (doubledPhraseCount(rendered.body, 'so you were well underway') > (mods > 0 ? 1 : 0)) {
      throw new Error(`doubled phrase in rendered body (${label})`);
    }
    const subject = `[TEST ${label} DB] ${rendered.subject}`;
    const info = await sendLifecycleMail({
      to: TO,
      subject,
      bodyMd: rendered.body,
      html: htmlFromMarkdown(rendered.body),
      bcc: '',
      test_recipient: TO,
      live_enabled: false,
      confirmMailbox: false,
    });
    const excerpt = rendered.body
      .split('\n')
      .find((l) => /opened|hadn't opened|got to/i.test(l));
    sends.push({ label, messageId: info.messageId, progressLine: excerpt });
    console.log(JSON.stringify(sends[sends.length - 1]));
  }
  return sends;
}

function doubledPhraseCount(text, phrase) {
  const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return (String(text).match(re) || []).length;
}

const sendOnly = process.argv.includes('--send-only');
if (!sendOnly) {
  const patch = await backupAndPatchDayPlus7();
  console.log(JSON.stringify({ phase: 'patch', ...patch }, null, 2));
}
const sends = await sendTests();
console.log(JSON.stringify({ phase: 'send', sends }, null, 2));