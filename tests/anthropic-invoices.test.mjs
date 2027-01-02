import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { parseAnthropicReceipt } = require(path.join(root, 'lib/photo-critique/anthropic-invoices.js'));

test('parseAnthropicReceipt reads receipt, VAT and credit', () => {
  const text = `
    Anthropic PBC
    Receipt number
    9BF0758D-28322921
    Amount paid
    $96.20
    VAT (20%)
    $16.03
  `;
  const row = parseAnthropicReceipt(text, '2027-01-02');
  assert.equal(row.receipt_no, '9BF0758D-28322921');
  assert.equal(row.total_usd, 96.2);
  assert.equal(row.vat_usd, 16.03);
  assert.equal(row.credit_usd, 80.17);
  assert.equal(row.paid_on, '2027-01-02');
});

test('parseAnthropicReceipt prefers receipt number over invoice number', () => {
  const text = `
    Anthropic PBC
    Invoice number
    2241-5515-8791
    Receipt number
    9BF0758D-28322921
    Amount paid
    $96.20
    VAT (20%)
    $16.03
  `;
  const row = parseAnthropicReceipt(text, '2027-01-02');
  assert.equal(row.receipt_no, '9BF0758D-28322921');
});

test('parseAnthropicReceipt infers 20% VAT when missing', () => {
  const text = 'Receipt number\n2412-3673-6839\nAmount paid\n$24.00\nAnthropic';
  const row = parseAnthropicReceipt(text, '2026-12-03');
  assert.equal(row.receipt_no, '2412-3673-6839');
  assert.equal(row.vat_usd, 4);
  assert.equal(row.credit_usd, 20);
});
