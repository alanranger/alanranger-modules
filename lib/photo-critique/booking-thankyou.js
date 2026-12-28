/** Squarespace booking → demo invite (1 photo + 1 re-edit). Go-live only. */

const { classifyLine } = require('./booking-thankyou-classify');
const { createInvite, decorateInvite } = require('./demo-invite');
const { classifyPlan } = require('./credits');
const { buildEmail1, buildEmail2, buildEmail2b, sendBookingMail } = require('./booking-thankyou-mail');

const SOURCE = 'booking_thank_you';
const TEST_SOURCE = 'booking_thankyou_test';
const TEST_TO = 'info+booking-critique-test@alanranger.com';
const SQS_BASE = 'https://api.squarespace.com/1.0/commerce/orders';
const UA = 'AlanRanger-Academy/booking-thankyou';

function sqsKey() {
  return String(process.env.SQUARESPACE_API_KEY || '').trim();
}

async function fetchOrdersWindow(modifiedAfter, modifiedBefore) {
  const key = sqsKey();
  if (!key) throw new Error('missing_env:SQUARESPACE_API_KEY');
  const orders = [];
  let qs = `?modifiedAfter=${encodeURIComponent(modifiedAfter)}&modifiedBefore=${encodeURIComponent(modifiedBefore)}`;
  for (let i = 0; i < 40; i += 1) {
    const r = await fetch(`${SQS_BASE}${qs}`, {
      headers: { Authorization: `Bearer ${key}`, 'User-Agent': UA, Accept: 'application/json' }
    });
    if (!r.ok) {
      const err = new Error(`squarespace_http_${r.status}`);
      err.status = r.status;
      throw err;
    }
    const page = await r.json();
    const rows = Array.isArray(page.result) ? page.result : [];
    for (const o of rows) orders.push(o);
    if (!page.pagination?.hasNextPage || !page.pagination?.nextPageCursor) break;
    qs = `?cursor=${encodeURIComponent(page.pagination.nextPageCursor)}`;
  }
  return orders;
}

async function fetchOrderById(id) {
  const key = sqsKey();
  if (!key) throw new Error('missing_env:SQUARESPACE_API_KEY');
  const r = await fetch(`${SQS_BASE}/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${key}`, 'User-Agent': UA, Accept: 'application/json' }
  });
  if (!r.ok) {
    const err = new Error(`squarespace_http_${r.status}`);
    err.status = r.status;
    throw err;
  }
  const page = await r.json();
  return page.result || page;
}

function maskOrder(order) {
  const email = orderEmail(order);
  const lines = Array.isArray(order.lineItems) ? order.lineItems : [];
  return {
    id: order.id,
    orderNumber: String(order.orderNumber || ''),
    createdOn: order.createdOn,
    refunded: isCancelledOrRefunded(order),
    email_host: (email.split('@')[1] || '').toLowerCase(),
    lines: lines.map((item) => ({
      productName: item.productName || '',
      ...classifyLine({ productName: item.productName, productUrl: item.productUrl }),
      event: parseEventDate(item)
    }))
  };
}

async function catalogOrders(days) {
  const n = Math.min(90, Math.max(1, Number(days) || 60));
  const before = new Date().toISOString();
  const after = new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
  const orders = await fetchOrdersWindow(after, before);
  return { ok: true, count: orders.length, orders: orders.map(maskOrder) };
}

async function replayOrder(sb, orderId, to, { preview } = {}) {
  const dest = String(to || TEST_TO).trim().toLowerCase();
  if (dest !== TEST_TO) throw new Error('replay_to_must_be_test_inbox');
  const order = await fetchOrderById(orderId);
  const origEmail = orderEmail(order);
  const would = {
    academy_member: origEmail ? await isAcademyMember(sb, origEmail) : false,
    active_invite: origEmail ? await hasActiveInvite(sb, origEmail) : false,
    twelve_month: origEmail ? await hasBookingIn12Months(sb, origEmail) : false,
    test_active_invite: await hasActiveInvite(sb, dest),
    refunded: isCancelledOrRefunded(order),
    no_email: !origEmail
  };
  const liveWouldSkip = would.active_invite ? 'active_invite'
    : would.twelve_month ? '12_month_cap' : null;
  if (would.refunded) return { ok: true, skip: 'cancelled', would, live_would_skip: 'cancelled', order: maskOrder(order) };
  if (would.no_email) return { ok: true, skip: 'no_email', would, order: maskOrder(order) };
  const lines = Array.isArray(order.lineItems) ? order.lineItems : [];
  let qualify = null;
  const excluded = [];
  for (const item of lines) {
    const cls = classifyLine({ productName: item.productName, productUrl: item.productUrl });
    if (cls.action === 'qualify') {
      qualify = { item, cls };
      break;
    }
    excluded.push({ productName: item.productName, ...cls });
  }
  if (!qualify) return { ok: true, skip: 'no_qualify_line', would, excluded, order: maskOrder(order) };
  if (would.academy_member) {
    return { ok: true, skip: 'academy_member', would, live_would_skip: 'academy_member', verdict: qualify.cls, order: maskOrder(order) };
  }
  const event = parseEventDate(qualify.item);
  if (preview) {
    return {
      ok: true,
      preview: true,
      would,
      live_would_skip: liveWouldSkip,
      skipped_guards: ['go_live', 'twelve_month', 'active_invite'],
      verdict: qualify.cls,
      event,
      order: maskOrder(order)
    };
  }
  const created = String(order.createdOn || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
  const accessIso = event.date ? plusDays(event.date, 30) : plusDays(created, 30);
  const out = await createInvite(sb, {
    name: orderName(order),
    email: dest,
    photos: 1,
    re_edits_per_photo: 1,
    access_days: 30,
    source: TEST_SOURCE,
    source_ref: String(order.orderNumber || order.id),
    event_date: event.date,
    event_ambiguous: event.ambiguous,
    product_title: qualify.item.productName || '',
    access_expires_at: accessIso,
    invite_expires_at: accessIso,
    test_recipient: dest
  }, TEST_SOURCE);
  const mail = buildEmail1({ ...out.invite, test_recipient: dest });
  const sent = await sendBookingMail(mail);
  await sb.from('critique_demo_invites').update({
    invite_sent_at: new Date().toISOString(),
    invite_send_count: 1,
    invite_last_message_id: (sent && sent.messageId) || null
  }).eq('id', out.invite.id);
  return {
    ok: true,
    would,
    live_would_skip: liveWouldSkip,
    skipped_guards: ['go_live', 'twelve_month', 'active_invite'],
    verdict: qualify.cls,
    event,
    invite_id: out.invite.id,
    to: dest,
    messageId: (sent && sent.messageId) || null
  };
}

function isCancelledOrRefunded(order) {
  const st = String(order.fulfillmentStatus || '').toUpperCase();
  if (st === 'CANCELED' || st === 'CANCELLED') return true;
  const gross = Number(order?.grandTotal?.value) || 0;
  const refunded = Number(order?.refundedTotal?.value) || 0;
  return refunded > 0 && refunded >= gross;
}

function isPickNMixRedemption(order) {
  if (Number(order?.grandTotal?.value || 0) !== 0) return false;
  const discounts = Array.isArray(order.discountLines) ? order.discountLines : [];
  return discounts.some((d) => /picknmix/i.test(String(d?.promoCode || d?.name || '')));
}

function orderEmail(order) {
  return String(order.customerEmail || order.billingAddress?.email || '').trim().toLowerCase();
}

function orderName(order) {
  const a = order.billingAddress || {};
  const n = [a.firstName, a.lastName].filter(Boolean).join(' ').trim();
  return n || 'there';
}

function collectDateHints(item) {
  const bits = [item?.productName];
  for (const v of item?.variantOptions || []) bits.push(v.value, v.optionName);
  for (const c of item?.customizations || []) bits.push(c.value);
  return bits.filter(Boolean).join(' ');
}

function parseEventDate(item) {
  const text = collectDateHints(item);
  const months = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  const re = new RegExp(`(\\d{1,2})\\s+(${months})[a-z]*\\s+(\\d{4})`, 'ig');
  const found = [];
  let m;
  while ((m = re.exec(text))) {
    const iso = new Date(`${m[1]} ${m[2]} ${m[3]} UTC`);
    if (!Number.isNaN(iso.getTime())) found.push(iso.toISOString().slice(0, 10));
  }
  const uniq = [...new Set(found)];
  if (uniq.length === 1) return { date: uniq[0], ambiguous: false };
  if (uniq.length > 1) return { date: null, ambiguous: true };
  return { date: null, ambiguous: false };
}

function plusDays(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

async function isAcademyMember(sb, email) {
  const { data } = await sb.from('ms_members_cache').select('plan_summary').eq('email', email).maybeSingle();
  const kind = classifyPlan(data?.plan_summary || null).kind;
  return kind !== 'none';
}

async function hasActiveInvite(sb, email) {
  const { data } = await sb.from('critique_demo_invites')
    .select('id,accepted_at,revoked_at,refunded_at,invite_expires_at,access_expires_at')
    .eq('email', email)
    .is('revoked_at', null)
    .is('refunded_at', null)
    .limit(20);
  const now = Date.now();
  return (data || []).some((row) => {
    if (row.access_expires_at && new Date(row.access_expires_at).getTime() <= now) return false;
    if (!row.accepted_at && row.invite_expires_at && new Date(row.invite_expires_at).getTime() <= now) return false;
    return true;
  });
}

async function hasBookingIn12Months(sb, email) {
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await sb.from('critique_demo_invites')
    .select('id')
    .eq('email', email)
    .eq('source', SOURCE)
    .is('refunded_at', null)
    .gte('created_at', since)
    .limit(1);
  return Boolean(data && data.length);
}

async function recordUnclassified(sb, order, item, reason) {
  const { error } = await sb.from('critique_booking_unclassified').insert({
    order_id: String(order.id || order.orderNumber || ''),
    order_number: String(order.orderNumber || ''),
    product_title: item?.productName || '',
    product_url: item?.productUrl || '',
    order_date: String(order.createdOn || '').slice(0, 10) || null,
    reason
  });
  if (error && !/duplicate|unique/i.test(error.message || '')) throw error;
}

async function revokeForRefund(sb, order) {
  const ref = String(order.orderNumber || order.id || '');
  const { data } = await sb.from('critique_demo_invites')
    .select('*')
    .eq('source', SOURCE)
    .eq('source_ref', ref)
    .maybeSingle();
  if (!data || data.refunded_at) return false;
  await sb.from('critique_demo_invites').update({
    revoked_at: new Date().toISOString(),
    refunded_at: new Date().toISOString()
  }).eq('id', data.id);
  return true;
}

async function createAndEmail(sb, order, item, event) {
  const email = orderEmail(order);
  const created = String(order.createdOn || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
  const accessIso = event.date ? plusDays(event.date, 30) : plusDays(created, 30);
  const out = await createInvite(sb, {
    name: orderName(order),
    email,
    photos: 1,
    re_edits_per_photo: 1,
    access_days: 30,
    source: SOURCE,
    source_ref: String(order.orderNumber || order.id),
    event_date: event.date,
    event_ambiguous: event.ambiguous,
    product_title: item.productName || '',
    access_expires_at: accessIso,
    invite_expires_at: accessIso
  }, SOURCE);
  const mail = buildEmail1(out.invite);
  const sent = await sendBookingMail(mail);
  await sb.from('critique_demo_invites').update({
    invite_sent_at: new Date().toISOString(),
    invite_send_count: 1,
    invite_last_message_id: (sent && sent.messageId) || null
  }).eq('id', out.invite.id);
  return out.invite;
}

async function processOrder(sb, order, goLiveAt) {
  const createdOn = new Date(order.createdOn || 0).getTime();
  if (goLiveAt && createdOn < new Date(goLiveAt).getTime()) return { skip: 'before_go_live' };
  if (isCancelledOrRefunded(order)) {
    const revoked = await revokeForRefund(sb, order);
    return { skip: revoked ? 'refund_revoked' : 'cancelled' };
  }
  if (isPickNMixRedemption(order)) return { skip: 'pnm_redemption' };
  const email = orderEmail(order);
  if (!email || !email.includes('@')) return { skip: 'no_email' };
  const lines = Array.isArray(order.lineItems) ? order.lineItems : [];
  let did = null;
  for (const item of lines) {
    const cls = classifyLine({ productName: item.productName, productUrl: item.productUrl });
    if (cls.action === 'exclude') continue;
    if (cls.action === 'unclassified') {
      await recordUnclassified(sb, order, item, cls.reason);
      continue;
    }
    if (await isAcademyMember(sb, email)) return { skip: 'academy_member' };
    if (await hasActiveInvite(sb, email)) return { skip: 'active_invite' };
    if (await hasBookingIn12Months(sb, email)) return { skip: '12_month_cap' };
    const event = parseEventDate(item);
    did = await createAndEmail(sb, order, item, event);
    break;
  }
  return did ? { invite: did } : { skip: 'no_qualify_line' };
}

async function ensureGoLive(sb) {
  const { data } = await sb.from('critique_booking_state').select('*').eq('id', 1).maybeSingle();
  if (data?.go_live_at) return data;
  const now = new Date().toISOString();
  const { data: row } = await sb.from('critique_booking_state').upsert({
    id: 1, go_live_at: now
  }).select('*').single();
  return row;
}

async function pollBookings(sb, { probe } = {}) {
  const before = new Date().toISOString();
  const after = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  if (probe) {
    const orders = await fetchOrdersWindow(after, before);
    return { ok: true, probe: true, key_present: true, order_count: orders.length };
  }
  const state = await ensureGoLive(sb);
  const since = state.last_poll_at || state.go_live_at || after;
  const orders = await fetchOrdersWindow(since, before);
  const results = [];
  for (const order of orders) {
    try {
      results.push(await processOrder(sb, order, state.go_live_at));
    } catch (e) {
      results.push({ skip: 'error', error: String(e.message || e).slice(0, 200) });
    }
  }
  await sb.from('critique_booking_state').update({
    last_poll_at: before, last_error: null
  }).eq('id', 1);
  return { ok: true, scanned: orders.length, results };
}

function londonHour() {
  return Number(new Date().toLocaleString('en-GB', {
    timeZone: 'Europe/London', hour: 'numeric', hour12: false
  }));
}

async function sendReminder(sb, invite) {
  const used = await decorateInvite(sb, invite);
  const built = used.photos_used > 0 ? buildEmail2b(invite) : buildEmail2(invite);
  await sendBookingMail(built);
  await sb.from('critique_demo_invites').update({
    reminder_sent_at: new Date().toISOString()
  }).eq('id', invite.id);
  return { id: invite.id, kind: used.photos_used > 0 ? '2b' : '2' };
}

async function runReminders(sb, { forceId, ignoreHour } = {}) {
  if (!ignoreHour && londonHour() !== 9 && !forceId) return { ok: true, idle: true, reason: 'not_0930_uk' };
  if (forceId) {
    const { data } = await sb.from('critique_demo_invites').select('*').eq('id', forceId).maybeSingle();
    if (!data) throw new Error('Invite not found');
    return { ok: true, sent: [await sendReminder(sb, data)] };
  }
  const from = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const to = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data } = await sb.from('critique_demo_invites')
    .select('*')
    .eq('source', SOURCE)
    .is('reminder_sent_at', null)
    .is('revoked_at', null)
    .is('refunded_at', null)
    .not('event_date', 'is', null)
    .gte('event_date', from)
    .lte('event_date', to)
    .limit(50);
  const sent = [];
  for (const invite of data || []) sent.push(await sendReminder(sb, invite));
  return { ok: true, sent };
}

async function bookingStats(sb) {
  const { data } = await sb.from('critique_demo_invites').select('*').eq('source', SOURCE).limit(500);
  const rows = data || [];
  const memberIds = rows.map((r) => r.member_id).filter(Boolean);
  let cost = 0;
  if (memberIds.length) {
    const { data: spend } = await sb.from('api_spend_log').select('cost_usd,memberstack_id').in('memberstack_id', memberIds);
    for (const s of spend || []) cost += Number(s.cost_usd) || 0;
  }
  let used = 0;
  let reedits = 0;
  let packs = 0;
  for (const row of rows) {
    const d = await decorateInvite(sb, row);
    if (d.photos_used > 0) used += 1;
    reedits += d.reedits_used;
    if (d.pack_bought > 0) packs += 1;
  }
  return { sent: rows.length, used, reedits, packs, cost_usd: Math.round(cost * 100) / 100 };
}

async function listUnclassified(sb) {
  const { data } = await sb.from('critique_booking_unclassified')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  return data || [];
}

module.exports = {
  SOURCE,
  TEST_SOURCE,
  TEST_TO,
  sqsKey,
  fetchOrdersWindow,
  classifyLine,
  parseEventDate,
  catalogOrders,
  replayOrder,
  pollBookings,
  runReminders,
  bookingStats,
  listUnclassified
};
