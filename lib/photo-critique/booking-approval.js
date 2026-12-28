/** Shape booking preview rows into the approval-screen sections. */

const { shortEventName } = require('./booking-thankyou-mail');

const REASON = {
  gift_voucher: 'Gift voucher: the buyer isn\'t the photographer',
  cancelled: 'Order cancelled or refunded',
  own_test: 'Your own test purchase',
  addon: 'Add-on to an existing booking, not a separate booking',
  'skip: member': 'Already an Academy member',
  academy_membership: 'Already an Academy member',
  ignored: 'You chose to ignore this order',
  pnm_redemption: 'Add-on to an existing booking',
  'skip: 12-month': 'Already invited this year',
  'skip: active invite': 'Already invited this year'
};

function plusDays(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function ukShort(iso) {
  if (!iso) return '';
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC'
  });
}

function bookedStamp(row) {
  const dates = [...new Set((row.order_dates || [row.order_date]).filter(Boolean))].sort();
  if (!dates.length) return '';
  if (dates.length === 1) return `booked ${ukShort(dates[0])}`;
  return `booked ${ukShort(dates[0])}–${ukShort(dates[dates.length - 1])}, ${dates.length} orders`;
}

function bookedWhen(row) {
  const start = row.event_start || '';
  const end = row.event_date || '';
  if (start && end && start !== end) return `${ukShort(start)} – ${ukShort(end)}`;
  if (end) return ukShort(end);
  return 'no lesson date';
}

function whatTheyGet(row) {
  if (!row.event_date) {
    return { line: 'Thank-you now only · no reminder', sub: 'valid 30 days' };
  }
  const remind = ukShort(plusDays(row.event_date, 2));
  const valid = ukShort(plusDays(row.event_date, 30));
  if (row.one_email_only) {
    return {
      line: `Thank-you now · reminder ~${remind}`,
      sub: `uses the first event · valid to ${valid}`
    };
  }
  return {
    line: `Thank-you now · reminder ~${remind}`,
    sub: `valid to ${valid}`
  };
}

function bookedLabel(row) {
  const name = shortEventName(row.product || '');
  const when = bookedWhen(row);
  const extra = row.one_email_only ? 'one email only (one per person per year)' : '';
  return { name, when: extra || when, extraWhen: extra ? when : '' };
}

function excludeReason(row) {
  if (row.exclude_reason) return REASON[row.exclude_reason] || row.exclude_reason;
  const v = row.verdict || '';
  if (REASON[v]) return REASON[v];
  if (v === 'excluded' && row.cls_reason && REASON[row.cls_reason]) return REASON[row.cls_reason];
  if (v === 'excluded') return 'Not a photography booking';
  return v || 'Not emailed';
}

function groupWont(rows) {
  const map = new Map();
  for (const row of rows) {
    const reason = excludeReason(row);
    if (!map.has(reason)) map.set(reason, []);
    map.get(reason).push(row);
  }
  return [...map.entries()].map(([reason, list]) => ({
    reason,
    count: list.length,
    names: list.map((r) => r.name).filter(Boolean),
    product: list[0]?.product || '',
    rows: list
  }));
}

function foldByPerson(rows) {
  const go = [];
  const other = [];
  const buckets = new Map();
  for (const row of rows) {
    if (!String(row.verdict || '').startsWith('qualify') || !row.person_key) {
      other.push(row);
      continue;
    }
    if (!buckets.has(row.person_key)) buckets.set(row.person_key, []);
    buckets.get(row.person_key).push(row);
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => String(a.event_date || '9999').localeCompare(String(b.event_date || '9999')));
    const first = { ...list[0] };
    if (list.length > 1) {
      first.one_email_only = true;
      first.order_ids = list.map((r) => r.order_id);
      first.products = list.map((r) => r.product);
      first.product = list.map((r) => shortEventName(r.product)).join(' + ');
      first.order_dates = list.map((r) => r.order_date);
    }
    go.push(first);
  }
  return { go, other };
}

function applyDecisions(go, ask, wont, decisions) {
  const map = new Map((decisions || []).map((d) => [d.order_id, d.decision]));
  function mark(row) {
    const ids = row.order_ids || [row.order_id];
    const hits = ids.map((id) => map.get(id)).filter(Boolean);
    row.decision = hits.includes('ignored') ? 'ignored' : (hits.includes('approved') ? 'approved' : '');
    return row;
  }
  const goMarked = go.map(mark);
  const askMarked = ask.map(mark);
  const ignored = [...goMarked, ...askMarked].filter((r) => r.decision === 'ignored');
  return {
    go: goMarked.filter((r) => r.decision !== 'ignored'),
    ask: askMarked.filter((r) => r.decision !== 'ignored'),
    wont: wont.concat(ignored.map((r) => ({ ...r, exclude_reason: 'ignored' })))
  };
}

function buildSections(rawRows, decisions) {
  const visible = (rawRows || []).filter((r) => r.verdict !== 'before_start_date');
  const folded = foldByPerson(visible);
  const ask = folded.other.filter((r) => r.verdict === 'unclassified');
  const wont = folded.other.filter((r) => r.verdict !== 'unclassified');
  const split = applyDecisions(folded.go, ask, wont, decisions);
  const go = split.go.map((r) => ({
    ...r, booked: bookedLabel(r), what: whatTheyGet(r), booked_stamp: bookedStamp(r)
  }));
  const askOut = split.ask.map((r) => ({
    ...r,
    booked: bookedLabel(r),
    booked_stamp: bookedStamp(r),
    why: 'Product isn\'t in the workshop or course list yet'
  }));
  const wontGroups = groupWont(split.wont);
  return {
    go,
    ask: askOut,
    wont: wontGroups,
    counts: {
      go: go.length,
      ask: askOut.length,
      wont: split.wont.length,
      ignored: split.wont.filter((r) => r.exclude_reason === 'ignored').length
    }
  };
}

module.exports = {
  REASON,
  plusDays,
  ukShort,
  whatTheyGet,
  bookedStamp,
  bookedLabel,
  excludeReason,
  groupWont,
  foldByPerson,
  buildSections
};
