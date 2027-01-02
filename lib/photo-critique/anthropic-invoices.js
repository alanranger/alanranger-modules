/** Anthropic invoice emails → api_topups. No live Console balance API exists. */

const { lifecycleSmtpIdentity } = require('../lifecycleEmailConfig');

const KNOWN_TOPUPS = Object.freeze([
  {
    paid_on: '2027-01-02',
    receipt_no: '9BF0758D-28322921',
    credit_usd: 80.17,
    vat_usd: 16.03,
    total_usd: 96.20,
    note: 'Anthropic auto-reload'
  }
]);

function isoDate(d) {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(x.getTime())) return null;
  return x.toISOString().slice(0, 10);
}

function parseAnthropicReceipt(text, paidOn) {
  const t = String(text || '').replace(/\r/g, '');
  if (!/anthropic/i.test(t) && !/receipt number/i.test(t)) return null;
  const rec = t.match(/receipt\s*(?:number|no\.?|#)\s*[:\s]*([A-Z0-9][A-Z0-9-]{5,})/i)
    || t.match(/invoice\s*(?:number|no\.?|#)\s*[:\s]*([A-Z0-9][A-Z0-9-]{5,})/i);
  const amt = t.match(/amount paid[:\s]*\$([0-9]+(?:\.[0-9]{2})?)/i)
    || t.match(/total[:\s]*\$([0-9]+(?:\.[0-9]{2})?)/i);
  if (!rec || !amt) return null;
  const total = Number(amt[1]);
  if (!Number.isFinite(total) || total <= 0) return null;
  const vatM = t.match(/VAT[^$]{0,40}\$([0-9]+(?:\.[0-9]{2})?)/i);
  const vat = vatM ? Number(vatM[1]) : Math.round((total / 6) * 100) / 100;
  const credit = Math.round((total - vat) * 100) / 100;
  return {
    paid_on: paidOn || isoDate(new Date()),
    receipt_no: rec[1],
    credit_usd: credit,
    vat_usd: vat,
    total_usd: Math.round(total * 100) / 100,
    note: 'Anthropic invoice email'
  };
}

async function upsertTopup(sb, row) {
  const { error } = await sb.from('api_topups').insert({
    paid_on: row.paid_on,
    receipt_no: row.receipt_no,
    credit_usd: row.credit_usd,
    vat_usd: row.vat_usd,
    total_usd: row.total_usd,
    note: row.note || null
  });
  if (error && error.code !== '23505' && !/duplicate|unique/i.test(error.message || '')) {
    throw new Error(error.message);
  }
}

async function fetchInvoiceEmails() {
  const cfg = lifecycleSmtpIdentity();
  if (!cfg.user || !cfg.pass) return { ok: false, error: 'IMAP not configured', rows: [] };
  const { ImapFlow } = require('imapflow');
  const client = new ImapFlow({
      host: process.env.EMAIL_IMAP_HOST || 'imap.gmail.com',
      port: 993,
      secure: true,
      auth: { user: cfg.user, pass: cfg.pass },
      logger: false,
      socketTimeout: 2500
    });
  try {
    await client.connect();
    try {
      await client.mailboxOpen('[Gmail]/All Mail');
    } catch (_e) {
      await client.mailboxOpen('INBOX');
    }
    const since = new Date(Date.now() - 120 * 86400000);
    let uids = await client.search({ since, from: 'anthropic.com' }, { uid: true });
    if (!uids || ![...uids].length) {
      uids = await client.search({ since, or: [{ from: 'stripe.com' }, { subject: 'Anthropic' }] }, { uid: true });
    }
    const slice = [...(uids || [])].slice(-20);
    const rows = [];
    if (slice.length) {
      for await (const msg of client.fetch({ uid: slice }, { envelope: true, source: true, uid: true })) {
        const paidOn = isoDate(msg.envelope && msg.envelope.date);
        const text = msg.source ? String(msg.source) : '';
        const parsed = parseAnthropicReceipt(text, paidOn);
        if (parsed) rows.push(parsed);
      }
    }
    await client.logout();
    return { ok: true, error: null, rows };
  } catch (err) {
    try { await client.logout(); } catch (_e) { /* ignore */ }
    return { ok: false, error: err.message || String(err), rows: [] };
  }
}

function alreadyHave(existing, row) {
  return (existing || []).some((e) => (
    e.receipt_no === row.receipt_no
    || (String(e.paid_on) === String(row.paid_on)
      && Number(e.total_usd) === Number(row.total_usd))
  ));
}

async function importAnthropicInvoices(sb) {
  let inserted = 0;
  for (const row of KNOWN_TOPUPS) {
    await upsertTopup(sb, row);
    inserted += 1;
  }
  const { data: existing } = await sb.from('api_topups').select('paid_on, receipt_no, total_usd');
  const mail = await fetchInvoiceEmails();
  for (const row of mail.rows) {
    if (alreadyHave(existing, row)) continue;
    await upsertTopup(sb, row);
    existing.push(row);
    inserted += 1;
  }
  return { inserted, mail_ok: mail.ok, mail_error: mail.error };
}

module.exports = {
  KNOWN_TOPUPS,
  parseAnthropicReceipt,
  importAnthropicInvoices
};
