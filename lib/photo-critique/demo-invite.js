/** Invite-only critique demo: grants, OTP, usage, revoke, expiry purge. */

const crypto = require('crypto');
const { appAbs, PATHS } = require('../site-urls');
const { ensureAccount } = require('./credits');
const { mintSession } = require('./member-auth');
const { deleteCritiqueAndStorage } = require('./storage');
const { OTP_TTL_MS, randomOtp, hashOtp, otpMatches, isHarnessEmail, isSmtpE2eEmail, isDisposableDemoEmail } = require('./demo-otp');
const {
  OTP_SEND_FAIL,
  assertOtpResendAllowed,
  logOtpSend,
  deliverOtpMail
} = require('./demo-otp-mail');
const {
  INVITE_SEND_FAIL,
  assertInviteResendAllowed,
  logInviteSend,
  deliverInviteMail
} = require('./demo-invite-mail');

const INVITE_LAPSE_DAYS = 14;
const DEMO_PREFIX = 'demo_';
const CONVERTED_SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const EMAIL_PROOF_EMAIL = 'info+email-proof@alanranger.com';
const EMAIL_PROOF_INVITE_EMAIL = 'info+email-invite@alanranger.com';

function isEmailProofAddress(email) {
  const e = String(email || '').toLowerCase();
  return e === EMAIL_PROOF_EMAIL || e === EMAIL_PROOF_INVITE_EMAIL;
}

function isDemoMemberId(memberId) {
  return String(memberId || '').startsWith(DEMO_PREFIX);
}

function memberIdFor(inviteId) {
  return `${DEMO_PREFIX}${inviteId}`;
}

function daysFromNow(days) {
  return new Date(Date.now() + Number(days) * 24 * 60 * 60 * 1000);
}

function ukDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London'
  });
}

function inviteLink(token) {
  return `${appAbs(PATHS.CRITIQUE_DEMO)}?invite=${encodeURIComponent(token)}`;
}

function inviteEmailLink(invite) {
  return inviteLink(invite.token);
}

function pasteMessage({ name, email, photos, expiresLabel, link }) {
  const first = String(name || 'there').split(/\s+/)[0];
  return [
    `Hi ${first}, here's private access to my AI photo critique. Upload up to ${photos} of your own photographs, read the critique, then upload a re-edit of each to see how the feedback helps.`,
    '',
    'Open my critique demo',
    link,
    '',
    `The link only works for ${email} and expires on ${expiresLabel}.`
  ].join('\n');
}

function grantDelta(invite) {
  const photos = Number(invite.photos_allowed) || 0;
  const reedits = Number(invite.re_edits_per_photo) || 0;
  return photos * (1 + reedits);
}

function isConvertedInvite(invite) {
  return Boolean(invite && invite.converted_from_demo_at);
}

function statusOf(invite, now = new Date()) {
  if (invite.revoked_at) return 'Revoked';
  if (isConvertedInvite(invite)) return 'Converted';
  if (invite.access_expires_at && new Date(invite.access_expires_at) <= now) return 'Expired';
  if (!invite.accepted_at && new Date(invite.invite_expires_at) <= now) return 'Expired';
  return null;
}

async function createInvite(sb, body, createdBy) {
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const photos = Number(body.photos != null ? body.photos : 3);
  const reedits = Number(body.re_edits_per_photo != null ? body.re_edits_per_photo : 1);
  const accessDays = Number(body.access_days != null ? body.access_days : 30);
  if (!name || !email || !email.includes('@')) throw new Error('Name and email required');
  if (photos < 1 || photos > 10 || reedits < 0 || reedits > 10) throw new Error('Allowance out of range');
  const token = crypto.randomBytes(24).toString('base64url');
  const invite_expires_at = body.invite_expires_at || daysFromNow(INVITE_LAPSE_DAYS).toISOString();
  const row = {
    name,
    email,
    token,
    photos_allowed: photos,
    re_edits_per_photo: reedits,
    access_days: accessDays,
    invite_expires_at,
    created_by: createdBy || 'admin'
  };
  if (body.source) row.source = String(body.source);
  if (body.source_ref) row.source_ref = String(body.source_ref);
  if (body.event_date) row.event_date = body.event_date;
  if (body.event_ambiguous) row.event_ambiguous = true;
  if (body.product_title) row.product_title = String(body.product_title).slice(0, 300);
  if (body.access_expires_at) row.access_expires_at = body.access_expires_at;
  if (body.test_recipient) row.test_recipient = String(body.test_recipient).trim().toLowerCase();
  const { data, error } = await sb.from('critique_demo_invites').insert(row).select('*').single();
  if (error) throw new Error(error.message);
  const link = inviteEmailLink(data);
  const out = {
    invite: data,
    link,
    paste_message: pasteMessage({
      name, email, photos, expiresLabel: ukDate(invite_expires_at), link
    })
  };
  if (body.email_invite_now) {
    out.invite = await sendInviteEmail(sb, data.id, { skipRowLoad: true, row: data });
  }
  return out;
}

function canSendInviteEmail(invite, now = Date.now()) {
  const st = statusOf(invite, new Date(now));
  if (st === 'Revoked' || st === 'Expired') return false;
  if (invite.accepted_at) return false;
  const photos = Number(invite.photos_allowed) || 0;
  const used = invite.photos_used;
  if (used != null && used > 0) return false;
  return true;
}

async function sendInviteEmail(sb, inviteId, { skipRowLoad, row } = {}) {
  const invite = skipRowLoad ? row : await sb.from('critique_demo_invites').select('*').eq('id', inviteId).maybeSingle().then((r) => r.data);
  if (!invite) throw new Error('Invite not found');
  if (!canSendInviteEmail(invite)) {
    const err = new Error('Invite email is only for active, unused invites.');
    err.code = 'INVITE_EMAIL_INELIGIBLE';
    throw err;
  }
  const now = Date.now();
  assertInviteResendAllowed(invite, now);
  const link = inviteEmailLink(invite);
  let mail = null;
  if (!isHarnessEmail(invite.email)) {
    try {
      mail = await deliverInviteMail({
        ...invite,
        lapse_label: ukDate(invite.invite_expires_at)
      }, link);
    } catch (e) {
      logInviteSend(invite, null, e);
      await sb.from('critique_demo_invites').update({
        invite_last_error: String(e.message || e).slice(0, 500)
      }).eq('id', invite.id);
      const err = new Error(INVITE_SEND_FAIL);
      err.code = 'INVITE_SEND_FAILED';
      throw err;
    }
    logInviteSend(invite, mail, null);
  }
  const sentAt = new Date(now).toISOString();
  const patch = {
    invite_sent_at: sentAt,
    invite_send_count: Number(invite.invite_send_count || 0) + 1,
    invite_last_message_id: (mail && mail.messageId) || null,
    invite_last_error: null
  };
  const { data, error } = await sb.from('critique_demo_invites').update(patch).eq('id', invite.id).select('*').single();
  if (error) throw new Error(error.message);
  return decorateInvite(sb, data);
}

async function inviteByToken(sb, token) {
  const { data, error } = await sb
    .from('critique_demo_invites')
    .select('*')
    .eq('token', String(token || ''))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function inviteByMember(sb, memberId) {
  const { data, error } = await sb
    .from('critique_demo_invites')
    .select('*')
    .eq('member_id', String(memberId || ''))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function sendOtp(sb, token, email) {
  const invite = await inviteByToken(sb, token);
  if (!invite) {
    const err = new Error('Invite not found');
    err.code = 'NOT_FOUND';
    throw err;
  }
  const want = String(email || '').trim().toLowerCase();
  if (want !== String(invite.email).toLowerCase()) {
    const err = new Error('This link only works for the invited email');
    err.code = 'EMAIL_MISMATCH';
    throw err;
  }
  const gate = uploadGate(invite);
  if (gate === 'lapsed' || gate === 'revoked' || gate === 'expired') {
    const err = new Error(gateMessage(gate, invite));
    err.code = gate.toUpperCase();
    throw err;
  }
  const now = Date.now();
  const pending = !!(invite.otp_hash && invite.otp_expires_at && new Date(invite.otp_expires_at).getTime() > now);
  let win;
  try {
    win = assertOtpResendAllowed(invite, now);
  } catch (e) {
    if (pending && (e.code === 'OTP_COOLDOWN' || e.code === 'OTP_RATE')) {
      return {
        ok: true,
        email: invite.email,
        name: invite.name,
        retry_after: e.retryAfter || 60,
        otp_pending: true,
        already_sent: true
      };
    }
    throw e;
  }
  const code = randomOtp();
  let mail = null;
  if (!isHarnessEmail(invite.email)) {
    try {
      mail = await deliverOtpMail(invite, code);
    } catch (e) {
      logOtpSend(invite, null, e);
      const err = new Error(OTP_SEND_FAIL);
      err.code = 'OTP_SEND_FAILED';
      throw err;
    }
    logOtpSend(invite, mail, null);
  }
  const patch = {
    otp_hash: hashOtp(code),
    otp_expires_at: new Date(now + OTP_TTL_MS).toISOString(),
    otp_attempts: 0,
    test_otp: (isHarnessEmail(invite.email) || isSmtpE2eEmail(invite.email)) ? code : null,
    otp_last_sent_at: new Date(now).toISOString(),
    otp_hour_started_at: win.startedAt,
    otp_sends_in_hour: win.count + 1,
    otp_last_message_id: (mail && mail.messageId) || null
  };
  const { error } = await sb.from('critique_demo_invites').update(patch).eq('id', invite.id);
  if (error) throw new Error(error.message);
  return {
    ok: true,
    email: invite.email,
    name: invite.name,
    retry_after: 60,
    otp_pending: true,
    already_sent: false
  };
}

async function insertDemoGrant(sb, account, invite, sourceRef) {
  const { data, error } = await sb.from('credit_ledger').insert({
    account_id: account.id,
    delta: grantDelta(invite),
    reason: 'demo_invite',
    source_ref: sourceRef,
    expires_at: invite.access_expires_at,
    created_by: 'demo',
    note: `demo invite ${invite.id}`
  }).select('*').maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function verifyOtp(sb, token, email, code) {
  const invite = await inviteByToken(sb, token);
  if (!invite) {
    const err = new Error('Invite not found');
    err.code = 'NOT_FOUND';
    throw err;
  }
  if (String(email || '').trim().toLowerCase() !== String(invite.email).toLowerCase()) {
    const err = new Error('This link only works for the invited email');
    err.code = 'EMAIL_MISMATCH';
    throw err;
  }
  if (!invite.otp_hash || !invite.otp_expires_at || new Date(invite.otp_expires_at) < new Date()) {
    const err = new Error('That code has expired. Request a new one.');
    err.code = 'OTP_EXPIRED';
    throw err;
  }
  if (Number(invite.otp_attempts) >= 8) {
    const err = new Error('Too many attempts. Request a new code.');
    err.code = 'OTP_LOCKED';
    throw err;
  }
  if (!otpMatches(code, invite.otp_hash)) {
    await sb.from('critique_demo_invites')
      .update({ otp_attempts: Number(invite.otp_attempts) + 1 })
      .eq('id', invite.id);
    const err = new Error('That code is not right.');
    err.code = 'OTP_BAD';
    throw err;
  }
  return completeInviteSignIn(sb, invite);
}

async function completeInviteSignIn(sb, invite) {
  const memberId = memberIdFor(invite.id);
  const account = await ensureAccount(sb, { memberstackId: memberId, email: invite.email });
  if (!account.is_demo_invite) {
    await sb.from('credit_accounts').update({ is_demo_invite: true, email: invite.email }).eq('id', account.id);
  }
  let next = { ...invite, member_id: memberId, account_id: account.id };
  if (!invite.accepted_at) {
    const access_expires_at = invite.access_expires_at || daysFromNow(invite.access_days).toISOString();
    next = { ...next, accepted_at: new Date().toISOString(), access_expires_at };
    await insertDemoGrant(sb, account, next, invite.id);
  }
  await sb.from('critique_demo_invites').update({
    accepted_at: next.accepted_at,
    access_expires_at: next.access_expires_at,
    member_id: memberId,
    account_id: account.id,
    otp_hash: null,
    otp_expires_at: null,
    test_otp: null,
    otp_attempts: 0
  }).eq('id', invite.id);
  const ttl = isConvertedInvite(next)
    ? CONVERTED_SESSION_TTL_SEC
    : Math.max(60, Math.floor((new Date(next.access_expires_at) - Date.now()) / 1000));
  const session = mintSession({ memberId, email: invite.email, isAdmin: false }, ttl);
  return { session, invite: next, memberId, ttl };
}

async function usageCounts(sb, memberId) {
  if (!memberId) return { photos_used: 0, reedits_used: 0 };
  const { data, error } = await sb
    .from('critiques')
    .select('id, parent_critique_id, status')
    .eq('member_id', memberId)
    .neq('status', 'failed');
  if (error) throw new Error(error.message);
  const rows = data || [];
  const started = (r) => r.status !== 'uploading';
  const photos_used = rows.filter((r) => !r.parent_critique_id && started(r)).length;
  const reedits_used = rows.filter((r) => r.parent_critique_id && started(r)).length;
  return { photos_used, reedits_used };
}

async function packCounts(sb, accountId) {
  if (!accountId) return { pack_bought: 0, pack_used: 0, pack_left: 0 };
  const { data, error } = await sb
    .from('credit_ledger')
    .select('id, delta, reason, grant_id')
    .eq('account_id', accountId)
    .in('reason', ['pack_purchase', 'critique_used']);
  if (error) throw new Error(error.message);
  const grantIds = new Set();
  let bought = 0;
  let used = 0;
  for (const r of data || []) {
    if (r.reason === 'pack_purchase') {
      bought += Number(r.delta) || 0;
      grantIds.add(r.id);
    }
  }
  for (const r of data || []) {
    if (r.reason !== 'critique_used' || !grantIds.has(r.grant_id)) continue;
    used += Math.abs(Number(r.delta) || 0);
  }
  return { pack_bought: bought, pack_used: used, pack_left: Math.max(0, bought - used) };
}

function daysLeft(invite, now = new Date()) {
  if (!invite.access_expires_at) return null;
  const ms = new Date(invite.access_expires_at) - now;
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function inviteCopy(invite) {
  const link = inviteEmailLink(invite);
  return {
    link,
    paste_message: pasteMessage({
      name: invite.name,
      email: invite.email,
      photos: invite.photos_allowed,
      expiresLabel: ukDate(invite.access_expires_at || invite.invite_expires_at),
      link
    })
  };
}

async function decorateInvite(sb, invite) {
  const { photos_used, reedits_used } = await usageCounts(sb, invite.member_id);
  const packs = await packCounts(sb, invite.account_id);
  const photos_allowed = Number(invite.photos_allowed) || 0;
  const photos_left = Math.max(0, photos_allowed - photos_used);
  const reedits_allowed = photos_allowed * (Number(invite.re_edits_per_photo) || 0);
  let status = invite.refunded_at ? 'Order refunded' : statusOf(invite);
  if (!status && photos_left <= 0 && invite.accepted_at) status = 'Used up';
  if (!status) status = 'Active';
  const accepted = Boolean(invite.accepted_at);
  const { link, paste_message } = inviteCopy(invite);
  const invite_email_eligible = canSendInviteEmail({ ...invite, photos_used });
  let invite_resend_in_sec = 0;
  if (invite.invite_sent_at) {
    const last = new Date(invite.invite_sent_at).getTime();
    const left = 10 * 60 * 1000 - (Date.now() - last);
    if (left > 0) invite_resend_in_sec = Math.ceil(left / 1000);
  }
  return {
    ...invite,
    photos_used,
    reedits_used,
    photos_left,
    reedits_allowed,
    days_left: daysLeft(invite),
    expires_label: ukDate(invite.access_expires_at || invite.invite_expires_at),
    expires_admin: isConvertedInvite(invite)
      ? `Converted · pack buyer · ${ukDate(invite.converted_from_demo_at)}`
      : (accepted
        ? ukDate(invite.access_expires_at)
        : `Invite lapses ${ukDate(invite.invite_expires_at)} · ${Number(invite.access_days) || 0} days access once accepted`),
    converted: isConvertedInvite(invite),
    converted_from_demo_at: invite.converted_from_demo_at || null,
    pack_bought: packs.pack_bought,
    pack_used: packs.pack_used,
    pack_left: packs.pack_left,
    status,
    link,
    paste_message,
    link_live: status === 'Active' || status === 'Used up' || status === 'Converted',
    invite_email_eligible,
    invite_resend_in_sec,
    source_label: invite.source === 'booking_thank_you'
      ? `Booking thank-you · #${invite.source_ref || ''}`
      : invite.source === 'booking_thankyou_test'
        ? `Booking test · #${invite.source_ref || ''}`
        : 'Manual'
  };
}

async function listInvites(sb) {
  const { data, error } = await sb
    .from('critique_demo_invites')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  const out = [];
  for (const row of data || []) out.push(await decorateInvite(sb, row));
  return out;
}

function uploadGate(invite, now = new Date()) {
  if (!invite) return 'none';
  if (invite.revoked_at) return 'revoked';
  if (isConvertedInvite(invite)) return 'ok';
  if (invite.access_expires_at && new Date(invite.access_expires_at) <= now) return 'expired';
  if (!invite.accepted_at && new Date(invite.invite_expires_at) <= now) return 'lapsed';
  return 'ok';
}

function gateMessage(gate, invite) {
  if (gate === 'revoked') return 'This demo access has been revoked.';
  if (gate === 'expired') return `Your demo ended on ${ukDate(invite.access_expires_at)}.`;
  if (gate === 'lapsed') return 'This invite has expired. Ask Alan for a new link.';
  return 'Upload is not available.';
}

async function assertCanUpload(sb, memberId, { parentId = null } = {}) {
  const invite = await inviteByMember(sb, memberId);
  if (!invite) {
    const err = new Error('Demo invite not found');
    err.code = 'NOT_FOUND';
    throw err;
  }
  const gate = uploadGate(invite);
  if (gate !== 'ok') {
    const err = new Error(gateMessage(gate, invite));
    err.code = gate.toUpperCase();
    err.invite = await decorateInvite(sb, invite);
    throw err;
  }
  const usage = await decorateInvite(sb, invite);
  if (isConvertedInvite(invite)) return usage;
  if (!parentId && usage.photos_left <= 0) {
    const err = new Error("You've used your demo");
    err.code = 'USED_UP';
    err.invite = usage;
    throw err;
  }
  if (parentId) {
    const { count, error } = await sb
      .from('critiques')
      .select('id', { count: 'exact', head: true })
      .eq('member_id', memberId)
      .eq('parent_critique_id', parentId)
      .neq('status', 'failed');
    if (error) throw new Error(error.message);
    if ((count || 0) >= Number(invite.re_edits_per_photo)) {
      const err = new Error('No re-edits left for this photo.');
      err.code = 'REEDIT_CAP';
      err.invite = usage;
      throw err;
    }
  }
  return usage;
}

async function addPhoto(sb, inviteId) {
  const { data: invite, error } = await sb.from('critique_demo_invites').select('*').eq('id', inviteId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!invite) throw new Error('Invite not found');
  if (isConvertedInvite(invite)) throw new Error('Converted pack buyers use pack credits, not demo +1 photo');
  const photos_allowed = Number(invite.photos_allowed) + 1;
  const { error: upErr } = await sb.from('critique_demo_invites').update({ photos_allowed }).eq('id', invite.id);
  if (upErr) throw new Error(upErr.message);
  if (invite.account_id && invite.access_expires_at) {
    const extra = 1 + Number(invite.re_edits_per_photo);
    await sb.from('credit_ledger').insert({
      account_id: invite.account_id,
      delta: extra,
      reason: 'demo_invite',
      source_ref: `${invite.id}:+1:${Date.now()}`,
      expires_at: invite.access_expires_at,
      created_by: 'admin',
      note: '+1 photo'
    });
  }
  return decorateInvite(sb, { ...invite, photos_allowed });
}

async function addDays(sb, inviteId, days = 7) {
  const { data: invite, error } = await sb.from('critique_demo_invites').select('*').eq('id', inviteId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!invite) throw new Error('Invite not found');
  if (isConvertedInvite(invite)) throw new Error('Converted pack buyers do not use demo +7 days');
  const base = invite.access_expires_at ? new Date(invite.access_expires_at) : new Date();
  const access_expires_at = new Date(base.getTime() + Number(days) * 24 * 60 * 60 * 1000).toISOString();
  const { error: upErr } = await sb.from('critique_demo_invites').update({ access_expires_at }).eq('id', invite.id);
  if (upErr) throw new Error(upErr.message);
  if (invite.account_id) {
    await sb.from('credit_ledger')
      .update({ expires_at: access_expires_at })
      .eq('account_id', invite.account_id)
      .eq('reason', 'demo_invite')
      .gt('delta', 0);
  }
  return decorateInvite(sb, { ...invite, access_expires_at });
}

async function revokeInvite(sb, inviteId) {
  const revoked_at = new Date().toISOString();
  const { data, error } = await sb
    .from('critique_demo_invites')
    .update({ revoked_at })
    .eq('id', inviteId)
    .select('*')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Invite not found');
  return decorateInvite(sb, data);
}

async function purgeInviteContent(sb, invite) {
  if (!invite.member_id) return { deleted: 0 };
  const { data: rows } = await sb.from('critiques').select('id').eq('member_id', invite.member_id);
  let deleted = 0;
  for (const row of rows || []) {
    await deleteCritiqueAndStorage(sb, row.id);
    deleted += 1;
  }
  return { deleted };
}

async function purgeExpired(sb, now = new Date()) {
  const { data, error } = await sb
    .from('critique_demo_invites')
    .select('*')
    .not('accepted_at', 'is', null)
    .lte('access_expires_at', now.toISOString());
  if (error) throw new Error(error.message);
  const results = [];
  for (const invite of data || []) {
    if (isConvertedInvite(invite)) continue;
    results.push({ id: invite.id, email: invite.email, ...(await purgeInviteContent(sb, invite)) });
  }
  return results;
}

/** First pack purchase: stop demo expiry purge; keep email-code sign-in on the demo member id. */
async function convertDemoOnPackPurchase(sb, memberId, at = new Date()) {
  if (!isDemoMemberId(memberId)) return { converted: false };
  const invite = await inviteByMember(sb, memberId);
  if (!invite) return { converted: false, reason: 'no_invite' };
  if (isConvertedInvite(invite)) return { converted: true, already: true, invite_id: invite.id };
  const converted_from_demo_at = at.toISOString();
  const { error } = await sb.from('critique_demo_invites')
    .update({ converted_from_demo_at }).eq('id', invite.id);
  if (error) throw new Error(error.message);
  if (invite.account_id) {
    const { error: acctErr } = await sb.from('credit_accounts')
      .update({ converted_from_demo_at }).eq('id', invite.account_id);
    if (acctErr) throw new Error(acctErr.message);
  }
  return { converted: true, invite_id: invite.id, converted_from_demo_at };
}

async function wipeHarnessAccount(sb, row) {
  if (!row) return;
  const memberId = row.memberstack_id || row.member_id;
  if (memberId) {
    const { data: rows } = await sb.from('critiques').select('id').eq('member_id', memberId);
    for (const crit of rows || []) await deleteCritiqueAndStorage(sb, crit.id);
  }
  let accountId = row.memberstack_id ? row.id : row.account_id;
  if (!accountId && memberId) {
    const { data: acct } = await sb.from('credit_accounts').select('id').eq('memberstack_id', memberId).maybeSingle();
    accountId = acct?.id;
  }
  if (accountId) {
    const { error: ledErr } = await sb.from('credit_ledger').delete().eq('account_id', accountId);
    if (ledErr) throw new Error(ledErr.message);
    const { error: acctErr } = await sb.from('credit_accounts').delete().eq('id', accountId);
    if (acctErr) throw new Error(acctErr.message);
  }
}

async function wipeHarnessDemoData(sb) {
  const { data: invites, error } = await sb.from('critique_demo_invites').select('*');
  if (error) throw new Error(error.message);
  const harnessInvites = (invites || []).filter((row) => isDisposableDemoEmail(row.email) && !isEmailProofAddress(row.email));
  for (const invite of harnessInvites) {
    await purgeInviteContent(sb, invite);
    await sb.from('critique_demo_invites').delete().eq('id', invite.id);
    await wipeHarnessAccount(sb, invite);
  }
  const { data: accts, error: acctErr } = await sb.from('credit_accounts').select('*').eq('is_demo_invite', true);
  if (acctErr) throw new Error(acctErr.message);
  for (const acct of accts || []) {
    if (!isDisposableDemoEmail(acct.email) || isEmailProofAddress(acct.email)) continue;
    await wipeHarnessAccount(sb, acct);
  }
}

/** Hard-delete one demo invite using the same purge + account wipe as expiry/harness. */
async function purgeInviteFully(sb, inviteId) {
  const id = String(inviteId || '');
  if (!id) throw new Error('Invite id required');
  const { data: invite, error } = await sb.from('critique_demo_invites').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!invite) return { found: false, invite_id: id };
  const content = await purgeInviteContent(sb, invite);
  const { error: delErr } = await sb.from('critique_demo_invites').delete().eq('id', id);
  if (delErr) throw new Error(delErr.message);
  await wipeHarnessAccount(sb, invite);
  return {
    found: true,
    invite_id: id,
    email: invite.email,
    member_id: invite.member_id,
    account_id: invite.account_id,
    critiques_deleted: content.deleted
  };
}

module.exports = {
  DEMO_PREFIX,
  INVITE_LAPSE_DAYS,
  CONVERTED_SESSION_TTL_SEC,
  isDemoMemberId,
  isConvertedInvite,
  memberIdFor,
  ukDate,
  inviteLink,
  pasteMessage,
  createInvite,
  sendInviteEmail,
  canSendInviteEmail,
  inviteByToken,
  inviteByMember,
  sendOtp,
  verifyOtp,
  decorateInvite,
  listInvites,
  uploadGate,
  gateMessage,
  assertCanUpload,
  addPhoto,
  addDays,
  revokeInvite,
  purgeInviteContent,
  purgeExpired,
  purgeInviteFully,
  wipeHarnessDemoData,
  grantDelta,
  completeInviteSignIn,
  convertDemoOnPackPurchase,
  EMAIL_PROOF_EMAIL,
  EMAIL_PROOF_INVITE_EMAIL,
  isEmailProofAddress
};
