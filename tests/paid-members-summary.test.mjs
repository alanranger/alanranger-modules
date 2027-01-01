import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePaidMembers, isPaidLiveMember } from '../lib/paid-members-summary.js';

const annualPaid = {
  member_id: 'mem_paid_annual',
  email: 'paid@example.com',
  plan_summary: { plan_type: 'annual', status: 'ACTIVE', is_paid: true }
};
const monthlyPaid = {
  member_id: 'mem_paid_monthly',
  email: 'month@example.com',
  plan_summary: { plan_type: 'monthly', status: 'ACTIVE', is_paid: true }
};
const complimentary = {
  member_id: 'mem_comp',
  email: 'comp@example.com',
  plan_summary: { plan_type: 'annual', status: 'ACTIVE', is_paid: false }
};
const internal = {
  member_id: 'mem_cmjyljfkm0hxg0sntegon6ghi',
  email: 'algenon@hotmail.com',
  plan_summary: { plan_type: 'annual', status: 'ACTIVE', is_paid: true }
};

test('summarizePaidMembers excludes complimentary, internal, and splits annual/monthly', () => {
  const s = summarizePaidMembers([annualPaid, monthlyPaid, complimentary, internal]);
  assert.equal(s.total, 2);
  assert.equal(s.annual, 1);
  assert.equal(s.monthly, 1);
  assert.equal(isPaidLiveMember(complimentary), false);
  assert.equal(isPaidLiveMember(internal), false);
});