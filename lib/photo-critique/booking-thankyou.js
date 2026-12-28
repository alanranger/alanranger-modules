/** Squarespace booking → demo invite (1 photo + 1 re-edit). Live only when Alan switches it on. */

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
      event: parseEventDate(item, order.createdOn)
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
  const event = parseEventDate(qualify.item, order.createdOn);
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
  const mail = buildEmail1({ ...out.invite, event_start: event.start, test_recipient: dest });
  const sent = await sendBookingMail({
    ...mail,
    source: TEST_SOURCE,
    live_enabled: false,
    replay: true,
    test_recipient: dest
  });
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

const COURSE_EVENTS = require('./course-events.json');
const WORKSHOP_EVENTS = require('./workshop-events.json');
const { buildSections } = require('./booking-approval');
const crypto = require('crypto');
const MONTH = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

function collectDateHints(item) {
  const bits = [item?.productName];
  for (const v of item?.variantOptions || []) bits.push(v.value, v.optionName);
  for (const c of item?.customizations || []) bits.push(c.value);
  return bits.filter(Boolean).join(' ');
}

function ymd(year, month, day) {
  const dt = new Date(Date.UTC(year, month, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month || dt.getUTCDate() !== day) return null;
  return dt.toISOString().slice(0, 10);
}

function yearFor(month, day, createdOn) {
  const created = String(createdOn || '').slice(0, 10);
  let year = /^\d{4}/.test(created) ? Number(created.slice(0, 4)) : new Date().getUTCFullYear();
  const cand = ymd(year, month, day);
  if (cand && created && cand < created) year += 1;
  return year;
}

function parseHintDates(text, createdOn) {
  const months = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  const found = [];
  let rest = String(text || '').replace(/(\d+)(?:st|nd|rd|th)/ig, '$1');
  rest = rest.replace(new RegExp(`(\\d{1,2})\\s*[-–]\\s*(?:[a-z]{3,9}\\s+)?(\\d{1,2})\\s+(${months})[a-z]*\\s+(\\d{4})`, 'ig'), (_, a, b, mon, y) => {
    const month = MONTH[mon.toLowerCase().slice(0, 3)];
    const start = ymd(Number(y), month, Number(a));
    const end = ymd(Number(y), month, Number(b));
    if (start) found.push(start);
    if (end) found.push(end);
    return ' ';
  });
  rest = rest.replace(new RegExp(`(${months})[a-z]*\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'ig'), (_, mon, d, y) => {
    const iso = ymd(Number(y), MONTH[mon.toLowerCase().slice(0, 3)], Number(d));
    if (iso) found.push(iso);
    return ' ';
  });
  rest = rest.replace(new RegExp(`(\\d{1,2})\\s+(${months})[a-z]*\\s+(\\d{4})`, 'ig'), (_, d, mon, y) => {
    const iso = ymd(Number(y), MONTH[mon.toLowerCase().slice(0, 3)], Number(d));
    if (iso) found.push(iso);
    return ' ';
  });
  rest = rest.replace(new RegExp(`(${months})[a-z]*\\.?\\s+(\\d{1,2})\\b`, 'ig'), (_, mon, d) => {
    const month = MONTH[mon.toLowerCase().slice(0, 3)];
    const iso = ymd(yearFor(month, Number(d), createdOn), month, Number(d));
    if (iso) found.push(iso);
    return ' ';
  });
  rest.replace(new RegExp(`(\\d{1,2})\\s+(${months})[a-z]*\\b`, 'ig'), (_, d, mon) => {
    const month = MONTH[mon.toLowerCase().slice(0, 3)];
    const iso = ymd(yearFor(month, Number(d), createdOn), month, Number(d));
    if (iso) found.push(iso);
    return ' ';
  });
  return [...new Set(found)].sort();
}

function courseFamily(item) {
  const t = `${item?.productName || ''} ${item?.productUrl || ''}`;
  return /lightroom/i.test(t) ? 'lightroom' : 'beginners';
}

function weekdayUtc(iso) {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

function workshopMatch(item, title) {
  const blob = `${item?.productName || ''} ${item?.productUrl || ''}`.toLowerCase();
  const t = String(title || '').toLowerCase();
  if (/hartland|devon/.test(blob) && /workshop/.test(blob)) return /hartland/.test(t);
  if (/chesterton/.test(blob)) return /chesterton/.test(t);
  if (/snowdonia/.test(blob)) return /snowdonia/.test(t) && !/fairy glen/.test(t);
  if (/secret of woodland|secrets of woodland/.test(blob)) return /secret/.test(t) && /woodland/.test(t);
  if (/dorset/.test(blob)) return /dorset/.test(t);
  if (/kenilworth/.test(blob)) return /kenilworth/.test(t);
  return false;
}

function lastFromWorkshop(calendar, item, start, createdOn) {
  const from = String(createdOn || '').slice(0, 10);
  const rows = (calendar || WORKSHOP_EVENTS).filter((row) => workshopMatch(item, row.t || row.title));
  const future = rows.filter((row) => !from || String(row.d || row.start_date || '') >= from);
  const pool = future.length ? future : rows;
  if (start) {
    const hit = pool.find((row) => row.d === start || row.e === start || row.start_date === start || row.end_date === start);
    if (hit) return hit;
  }
  if (pool.length === 1) return pool[0];
  return null;
}

function lastFromCalendar(calendar, family, start) {
  if (!start || !Array.isArray(calendar)) return null;
  const until = plusDays(start, 16).slice(0, 10);
  const dow = weekdayUtc(start);
  const week3 = calendar.filter((row) => {
    const title = row.t || row.title || '';
    const date = row.d || row.start_date || '';
    if (!date || date < start || date > until) return false;
    if (weekdayUtc(date) !== dow) return false;
    if (!/week\s*3\s*of\s*3/i.test(title)) return false;
    if (family === 'lightroom') return /lightroom/i.test(title);
    return /beginner|camera courses for beginners/i.test(title);
  });
  week3.sort((a, b) => String(a.d || a.start_date).localeCompare(String(b.d || b.start_date)));
  const pick = week3[week3.length - 1];
  return pick ? (pick.d || pick.start_date) : null;
}

function parseEventDate(item, createdOn, calendar) {
  const uniq = parseHintDates(collectDateHints(item), createdOn);
  const reason = classifyLine({
    productName: item?.productName, productUrl: item?.productUrl
  }).reason;
  const start = uniq[0] || null;
  if (reason === 'course' && start) {
    const calLast = lastFromCalendar(calendar || COURSE_EVENTS, courseFamily(item), start);
    if (calLast) return { date: calLast, start, ambiguous: false, rule: 'last_session' };
    if (uniq.length > 1) {
      return { date: uniq[uniq.length - 1], start, ambiguous: true, rule: 'last_session' };
    }
    return {
      date: plusDays(start, 14).slice(0, 10),
      start,
      ambiguous: false,
      rule: 'start_plus_2_weeks'
    };
  }
  if (reason === 'workshop') {
    const hit = lastFromWorkshop(calendar || WORKSHOP_EVENTS, item, start, createdOn);
    if (hit) {
      const end = hit.e || hit.end_date || hit.d || hit.start_date;
      const begin = start || hit.d || hit.start_date || end;
      return { date: end, start: begin, ambiguous: false, rule: 'last_session' };
    }
  }
  if (uniq.length >= 1) {
    return {
      date: uniq[uniq.length - 1],
      start: uniq[0],
      ambiguous: uniq.length > 1,
      rule: uniq.length > 1 ? 'last_session' : null
    };
  }
  return { date: null, start: null, ambiguous: false, rule: null };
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

function londonYmd() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
}

function maskEmail(email) {
  const [user, host] = String(email || '').split('@');
  if (!host) return '';
  return `${(user || '').slice(0, 1)}***@${host}`;
}

function personKey(email) {
  return crypto.createHash('sha1').update(String(email || '').toLowerCase()).digest('hex').slice(0, 12);
}

const SEND_CHECK_TO = 'info+booking-send-check@alanranger.com';
const AUTO_CHECK_TO = 'info+booking-auto-check@alanranger.com';

function orderRefs(order) {
  return [...new Set([String(order.orderNumber || ''), String(order.id || '')].filter(Boolean))];
}

function isOwnPurchase(order) {
  const email = orderEmail(order);
  if (email === SEND_CHECK_TO || email === AUTO_CHECK_TO) return false;
  const name = orderName(order).toLowerCase().replace(/\s+/g, ' ').trim();
  return /@alanranger\.com$/i.test(email) || name === 'alan ranger';
}

async function findBookingInvite(sb, order) {
  const refs = [...new Set([String(order.orderNumber || ''), String(order.id || '')].filter(Boolean))];
  if (!refs.length) return null;
  const { data } = await sb.from('critique_demo_invites')
    .select('id,invite_sent_at,booking_sent_via,source_ref')
    .eq('source', SOURCE)
    .in('source_ref', refs)
    .is('revoked_at', null)
    .limit(1);
  return (data && data[0]) || null;
}

async function getBookingState(sb) {
  const { data } = await sb.from('critique_booking_state').select('*').eq('id', 1).maybeSingle();
  return data || { id: 1, live_enabled: false, start_date: null, go_live_at: null };
}

async function inspectOrder(sb, order, startDate) {
  const created = String(order.createdOn || '').slice(0, 10);
  const email = orderEmail(order);
  const base = {
    order_id: String(order.id || ''),
    order_number: String(order.orderNumber || ''),
    order_date: created,
    name: orderName(order),
    email_masked: maskEmail(email),
    product: '',
    event_date: '',
    event_passed: false,
    verdict: ''
  };
  if (startDate && created && created < startDate) return { ...base, verdict: 'before_start_date' };
  if (isOwnPurchase(order)) {
    return { ...base, product: (order.lineItems || [])[0]?.productName || '', verdict: 'excluded', exclude_reason: 'own_test', cls_reason: 'own_test' };
  }
  if (isCancelledOrRefunded(order)) return { ...base, verdict: 'cancelled' };
  if (isPickNMixRedemption(order)) return { ...base, verdict: 'pnm_redemption' };
  if (!email || !email.includes('@')) return { ...base, verdict: 'no_email' };
  const lines = Array.isArray(order.lineItems) ? order.lineItems : [];
  let qualify = null;
  let lastExclude = null;
  let lastUnclass = null;
  for (const item of lines) {
    const cls = classifyLine({ productName: item.productName, productUrl: item.productUrl });
    if (cls.action === 'qualify') {
      qualify = { item, cls };
      break;
    }
    if (cls.action === 'exclude') lastExclude = { item, cls };
    else lastUnclass = { item, cls };
  }
  base.person_key = personKey(email);
  if (!qualify) {
    const miss = lastExclude || lastUnclass;
    return {
      ...base,
      product: miss?.item?.productName || '',
      verdict: lastExclude ? 'excluded' : 'unclassified',
      cls_reason: (miss?.cls?.reason) || '',
      exclude_reason: lastExclude ? (miss?.cls?.reason || 'excluded') : ''
    };
  }
  const event = parseEventDate(qualify.item, order.createdOn);
  base.product = qualify.item.productName || '';
  base.event_date = event.date || '';
  base.event_start = event.start || '';
  base.event_rule = event.rule || '';
  base.cls_reason = qualify.cls.reason;
  const passed = Boolean(event.date && event.date < londonYmd());
  const existing = await findBookingInvite(sb, order);
  if (existing && existing.invite_sent_at) {
    return {
      ...base,
      event_passed: passed,
      event_rule: event.rule || '',
      verdict: passed ? 'qualify · email 1 only (event passed)' : 'qualify',
      sent_at: existing.invite_sent_at,
      sent_via: existing.booking_sent_via || 'manual'
    };
  }
  if (await isAcademyMember(sb, email)) return { ...base, verdict: 'skip: member' };
  if (await hasActiveInvite(sb, email)) return { ...base, verdict: 'skip: active invite' };
  if (await hasBookingIn12Months(sb, email)) return { ...base, verdict: 'skip: 12-month' };
  return {
    ...base,
    event_passed: passed,
    event_rule: event.rule || '',
    verdict: passed ? 'qualify · email 1 only (event passed)' : 'qualify'
  };
}

function previewCounts(rows) {
  const counts = {
    invite: 0, excluded: 0, unclassified: 0, skip_member: 0, skip_12m: 0, other: 0
  };
  for (const r of rows) {
    const v = r.verdict || '';
    if (v.startsWith('qualify')) counts.invite += 1;
    else if (v === 'excluded') counts.excluded += 1;
    else if (v === 'unclassified') counts.unclassified += 1;
    else if (v === 'skip: member') counts.skip_member += 1;
    else if (v === 'skip: 12-month') counts.skip_12m += 1;
    else counts.other += 1;
  }
  return counts;
}

async function listDecisions(sb) {
  const { data, error } = await sb.from('critique_booking_decisions').select('order_id,decision');
  if (error) throw error;
  return data || [];
}

async function hasSentInviteForOrder(sb, order) {
  const refs = orderRefs(order);
  if (!refs.length) return false;
  const { data } = await sb.from('critique_demo_invites')
    .select('id')
    .eq('source', SOURCE)
    .in('source_ref', refs)
    .is('refunded_at', null)
    .limit(1);
  return Boolean(data && data.length);
}

async function isOrderIgnored(sb, orderId) {
  const { data } = await sb.from('critique_booking_decisions')
    .select('decision')
    .eq('order_id', String(orderId))
    .maybeSingle();
  return data?.decision === 'ignored';
}

async function saveDecision(sb, orderId, decision) {
  const id = String(orderId || '');
  if (!id) throw new Error('order_id required');
  if (!decision) {
    await sb.from('critique_booking_decisions').delete().eq('order_id', id);
    return { ok: true, order_id: id, decision: '' };
  }
  if (decision !== 'approved' && decision !== 'ignored') throw new Error('bad_decision');
  const { data, error } = await sb.from('critique_booking_decisions').upsert({
    order_id: id, decision, updated_at: new Date().toISOString()
  }, { onConflict: 'order_id' }).select('order_id,decision').single();
  if (error) throw error;
  if (!data) throw new Error('decision_not_saved');
  return { ok: true, order_id: data.order_id, decision: data.decision };
}

async function resetDecisions(sb) {
  await sb.from('critique_booking_decisions').delete().neq('order_id', '');
  return { ok: true };
}

async function previewFromStart(sb, startDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ''))) throw new Error('start_date required');
  const after = `${startDate}T00:00:00.000Z`;
  const before = new Date().toISOString();
  const orders = await fetchOrdersWindow(after, before);
  const rows = [];
  for (const o of orders) {
    const row = await inspectOrder(sb, o, startDate);
    if (row.verdict === 'before_start_date') continue;
    rows.push(row);
  }
  await sb.from('critique_booking_state').update({ start_date: startDate }).eq('id', 1);
  const decisions = await listDecisions(sb);
  let sections = buildSections(rows, decisions);
  sections = await enrichSectionsWithSent(sb, sections);
  const state = await getBookingState(sb);
  return {
    ok: true,
    start_date: startDate,
    live_enabled: Boolean(state.live_enabled),
    approval_required: state.approval_required !== false,
    last_poll_at: state.last_poll_at || null,
    counts: previewCounts(rows),
    sections,
    rows
  };
}

async function enrichSectionsWithSent(sb, sections) {
  const { data: invites } = await sb.from('critique_demo_invites')
    .select('source_ref, invite_sent_at, booking_sent_via')
    .eq('source', SOURCE)
    .not('invite_sent_at', 'is', null);
  const byRef = new Map();
  for (const inv of invites || []) {
    if (inv.source_ref) byRef.set(String(inv.source_ref), inv);
  }
  function markRows(rows) {
    return (rows || []).map((row) => {
      const refs = [...new Set([
        row.order_id,
        row.order_number,
        ...(row.order_ids || []),
        ...(row.order_numbers || [])
      ].map(String).filter(Boolean))];
      let hit = null;
      for (const ref of refs) {
        if (byRef.has(ref)) {
          hit = byRef.get(ref);
          break;
        }
      }
      if (!hit?.invite_sent_at) return row;
      return {
        ...row,
        sent_at: hit.invite_sent_at,
        sent_automatically: hit.booking_sent_via === 'automatic'
      };
    });
  }
  return {
    ...sections,
    go: markRows(sections.go),
    ask: markRows(sections.ask)
  };
}

async function setAutomaticSending(sb, enabled) {
  const on = Boolean(enabled);
  await sb.from('critique_booking_state').update(
    on ? { live_enabled: true, approval_required: false } : { live_enabled: false, approval_required: true }
  ).eq('id', 1);
  return getBookingState(sb);
}

async function sendApproved(sb, orderIds) {
  const decided = new Map((await listDecisions(sb)).map((d) => [d.order_id, d.decision]));
  const ids = [...new Set((orderIds || []).map(String).filter(Boolean))];
  const results = [];
  for (const orderId of ids) {
    const decision = decided.get(orderId);
    if (decision === 'ignored') {
      results.push({ order_id: orderId, ok: true, skip: 'ignored' });
      continue;
    }
    if (decision !== 'approved') {
      results.push({ order_id: orderId, ok: true, skip: 'not_approved' });
      continue;
    }
    try {
      const out = await sendOneLive(sb, orderId);
      const invite = out.invite || null;
      results.push({
        order_id: orderId,
        ok: !out.skip,
        skip: out.skip || null,
        name: out.name || invite?.name || null,
        sent_at: invite ? new Date().toISOString() : null,
        invite_id: invite?.id || out.invite_id || null
      });
    } catch (e) {
      results.push({ order_id: orderId, ok: false, error: String(e.message || e).slice(0, 200) });
    }
  }
  return { ok: true, test_inbox: false, results };
}

async function enableLive(sb, startDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ''))) throw new Error('start_date required');
  await sb.from('critique_booking_state').update({
    live_enabled: true,
    start_date: startDate,
    go_live_at: new Date().toISOString()
  }).eq('id', 1);
  return getBookingState(sb);
}

async function sendLiveOrder(sb, order) {
  const state = await getBookingState(sb);
  const orderId = String(order.id || '');
  const inspected = await inspectOrder(sb, order, state.start_date);
  if (!String(inspected.verdict || '').startsWith('qualify')) {
    return { ok: true, skip: inspected.verdict, order_id: orderId, name: orderName(order) };
  }
  try {
    const out = await processOrder(sb, order, state.start_date, { sentVia: 'manual' });
    return { ok: true, order_id: orderId, name: orderName(order), ...out };
  } catch (e) {
    if (/duplicate|unique/i.test(String(e.message || e))) {
      return { ok: true, skip: 'already_sent', order_id: orderId, name: orderName(order) };
    }
    throw e;
  }
}

async function sendOneLive(sb, orderId) {
  const order = await fetchOrderById(orderId);
  return sendLiveOrder(sb, order);
}

async function createAndEmail(sb, order, item, event, { sentVia = 'manual' } = {}) {
  const email = orderEmail(order);
  const created = String(order.createdOn || '').slice(0, 10) || londonYmd();
  const today = londonYmd();
  const passed = Boolean(event.date && event.date < today);
  const accessIso = passed ? plusDays(today, 30) : (event.date ? plusDays(event.date, 30) : plusDays(created, 30));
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
  const mail = buildEmail1({ ...out.invite, event_start: event.start });
  const sent = await sendBookingMail({ ...mail, source: SOURCE });
  const via = sentVia === 'automatic' ? 'automatic' : 'manual';
  const patch = {
    invite_sent_at: new Date().toISOString(),
    invite_send_count: 1,
    invite_last_message_id: (sent && sent.messageId) || null,
    booking_sent_via: via
  };
  if (passed) patch.reminder_sent_at = new Date().toISOString();
  await sb.from('critique_demo_invites').update(patch).eq('id', out.invite.id);
  return out.invite;
}

async function processOrder(sb, order, startDate, { sentVia = 'automatic', dryRun = false } = {}) {
  const orderId = String(order.id || '');
  const orderNumber = String(order.orderNumber || '');
  if (sentVia === 'automatic' && await isOrderIgnored(sb, orderId)) {
    return { skip: 'ignored' };
  }
  const createdOn = String(order.createdOn || '').slice(0, 10);
  if (startDate && createdOn && createdOn < startDate) return { skip: 'before_start_date' };
  if (await hasSentInviteForOrder(sb, order)) return { skip: 'already_sent' };
  if (isCancelledOrRefunded(order)) {
    if (dryRun) return { skip: 'cancelled' };
    const revoked = await revokeForRefund(sb, order);
    return { skip: revoked ? 'refund_revoked' : 'cancelled' };
  }
  if (isOwnPurchase(order)) return { skip: 'own_test' };
  if (isPickNMixRedemption(order)) return { skip: 'pnm_redemption' };
  const email = orderEmail(order);
  if (!email || !email.includes('@')) return { skip: 'no_email' };
  const lines = Array.isArray(order.lineItems) ? order.lineItems : [];
  let qualifyItem = null;
  for (const item of lines) {
    const cls = classifyLine({ productName: item.productName, productUrl: item.productUrl });
    if (cls.action === 'exclude') continue;
    if (cls.action === 'unclassified') {
      if (!dryRun) await recordUnclassified(sb, order, item, cls.reason);
      continue;
    }
    qualifyItem = item;
    break;
  }
  if (!qualifyItem) return { skip: 'no_qualify_line' };
  if (await isAcademyMember(sb, email)) return { skip: 'academy_member' };
  if (await hasActiveInvite(sb, email)) return { skip: 'active_invite' };
  if (await hasBookingIn12Months(sb, email)) return { skip: '12_month_cap' };
  if (dryRun) {
    return {
      would_send: true,
      order_id: orderId,
      order_number: orderNumber,
      email_masked: maskEmail(email)
    };
  }
  const event = parseEventDate(qualifyItem, order.createdOn);
  const did = await createAndEmail(sb, order, qualifyItem, event, { sentVia });
  return did ? { invite: did } : { skip: 'no_qualify_line' };
}

async function dryRunAutomaticPoll(sb, { full } = {}) {
  const state = await getBookingState(sb);
  const before = new Date().toISOString();
  const after = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  const since = full && state.start_date
    ? `${state.start_date}T00:00:00.000Z`
    : (state.last_poll_at || (state.start_date ? `${state.start_date}T00:00:00.000Z` : after));
  const orders = await fetchOrdersWindow(since, before);
  const would_email = [];
  const skips = [];
  for (const order of orders) {
    const r = await processOrder(sb, order, state.start_date, { dryRun: true, sentVia: 'automatic' });
    if (r.would_send) {
      would_email.push({
        order_id: r.order_id,
        order_number: r.order_number,
        email_masked: r.email_masked
      });
    } else {
      skips.push({
        order_id: String(order.id || ''),
        order_number: String(order.orderNumber || ''),
        skip: r.skip || 'unknown'
      });
    }
  }
  return {
    ok: true,
    dry_run: true,
    start_date: state.start_date,
    since,
    scanned: orders.length,
    would_email,
    skips,
    nobody: would_email.length === 0
  };
}

async function pollBookings(sb, { probe, dryRun, extraOrders } = {}) {
  const before = new Date().toISOString();
  const after = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  if (probe) {
    const orders = await fetchOrdersWindow(after, before);
    return { ok: true, probe: true, key_present: true, order_count: orders.length };
  }
  if (dryRun) return dryRunAutomaticPoll(sb);
  const state = await getBookingState(sb);
  const wait = !state.live_enabled || state.approval_required !== false;
  if (wait) {
    const orders = await fetchOrdersWindow(after, before);
    const preview = [];
    for (const o of orders) preview.push(await inspectOrder(sb, o, state.start_date));
    return {
      ok: true,
      live_enabled: Boolean(state.live_enabled),
      approval_required: true,
      scanned: orders.length,
      preview: preview.map((r) => ({ order_number: r.order_number, verdict: r.verdict }))
    };
  }
  const since = state.last_poll_at || (state.start_date ? `${state.start_date}T00:00:00.000Z` : after);
  const orders = await fetchOrdersWindow(since, before);
  if (Array.isArray(extraOrders)) {
    for (const row of extraOrders) orders.push(row);
  }
  const results = [];
  for (const order of orders) {
    try {
      results.push(await processOrder(sb, order, state.start_date, { sentVia: 'automatic' }));
    } catch (e) {
      results.push({ skip: 'error', error: String(e.message || e).slice(0, 200) });
    }
  }
  await sb.from('critique_booking_state').update({
    last_poll_at: before, last_error: null
  }).eq('id', 1);
  return { ok: true, live_enabled: true, scanned: orders.length, results };
}

function londonHour() {
  return Number(new Date().toLocaleString('en-GB', {
    timeZone: 'Europe/London', hour: 'numeric', hour12: false
  }));
}

async function sendReminder(sb, invite) {
  if (!invite.event_date) return { id: invite.id, skipped: true, reason: 'no_event_date' };
  const used = await decorateInvite(sb, invite);
  const built = used.photos_used > 0 ? buildEmail2b(invite) : buildEmail2(invite);
  await sendBookingMail(built);
  await sb.from('critique_demo_invites').update({
    reminder_sent_at: new Date().toISOString()
  }).eq('id', invite.id);
  return { id: invite.id, kind: used.photos_used > 0 ? '2b' : '2' };
}

async function listReminderDue(sb, source) {
  const from = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const to = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data } = await sb.from('critique_demo_invites')
    .select('*')
    .eq('source', source || SOURCE)
    .is('reminder_sent_at', null)
    .is('revoked_at', null)
    .is('refunded_at', null)
    .not('event_date', 'is', null)
    .gte('event_date', from)
    .lte('event_date', to)
    .limit(50);
  return data || [];
}

async function runReminders(sb, { forceId, ignoreHour } = {}) {
  const state = await getBookingState(sb);
  if (forceId) {
    const { data } = await sb.from('critique_demo_invites').select('*').eq('id', forceId).maybeSingle();
    if (!data) throw new Error('Invite not found');
    if (!state.live_enabled && data.source !== TEST_SOURCE) {
      return { ok: true, skipped: true, reason: 'live_off' };
    }
    const sent = await sendReminder(sb, data);
    if (sent.skipped) return { ok: true, skipped: true, reason: sent.reason };
    return { ok: true, sent: [sent] };
  }
  if (!state.live_enabled) return { ok: true, idle: true, reason: 'live_off' };
  if (!ignoreHour && londonHour() !== 9) return { ok: true, idle: true, reason: 'not_0930_uk' };
  const sent = [];
  for (const invite of await listReminderDue(sb, SOURCE)) sent.push(await sendReminder(sb, invite));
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
  lastFromCalendar,
  listReminderDue,
  catalogOrders,
  replayOrder,
  pollBookings,
  runReminders,
  bookingStats,
  listUnclassified,
  getBookingState,
  previewFromStart,
  enableLive,
  sendOneLive,
  sendLiveOrder,
  SEND_CHECK_TO,
  AUTO_CHECK_TO,
  dryRunAutomaticPoll,
  setAutomaticSending,
  processOrder,
  enrichSectionsWithSent,
  saveDecision,
  resetDecisions,
  sendApproved,
  isOwnPurchase,
  buildSections
};
