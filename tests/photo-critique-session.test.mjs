import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';
import {
  sessionNeedsRefresh,
  sessionMsLeft,
  REFRESH_BEFORE_MS,
  ADMIN_RENEW_BEFORE_MS,
  adminSessionNeedsRenew,
  resolveMemberToolSession,
  isAllowedHandoffReturn
} from '../lib/photo-critique/client-session.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession, readSession, ADMIN_SESSION_TTL_SEC, SESSION_TTL_SEC } = require('../lib/photo-critique/member-auth.js');

test('sessionNeedsRefresh is true when missing or under 10 minutes', () => {
  assert.equal(sessionNeedsRefresh(null), true);
  const soon = mintSession({ memberId: 't', email: 't@test' }, 5 * 60);
  assert.equal(sessionNeedsRefresh(soon), true);
  assert.ok(sessionMsLeft(soon) < REFRESH_BEFORE_MS);
});

test('sessionNeedsRefresh is false when more than 10 minutes remain', () => {
  const ok = mintSession({ memberId: 't', email: 't@test' }, 2 * 60 * 60);
  assert.equal(sessionNeedsRefresh(ok), false);
  assert.ok(sessionMsLeft(ok) > REFRESH_BEFORE_MS);
});

test('resolveMemberToolSession handoffs on Academy referrer with stale storage', () => {
  const stale = mintSession({ memberId: 'admin-1', email: 'a@test', isAdmin: true }, 3600);
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: null,
      referrerHost: 'www.alanranger.com',
      boundMemberId: 'admin-1',
      storedToken: stale
    }),
    { action: 'handoff' }
  );
});

test('resolveMemberToolSession adopts launcher session query', () => {
  const fresh = mintSession({ memberId: 'mem-b', email: 'b@test' }, 3600);
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: fresh,
      referrerHost: 'www.alanranger.com',
      boundMemberId: 'admin-1',
      storedToken: mintSession({ memberId: 'admin-1', email: 'a@test', isAdmin: true }, 3600)
    }),
    { action: 'adopt', token: fresh }
  );
});

test('resolveMemberToolSession keeps admin token in review iframe without handoff', () => {
  const admin = mintSession({ memberId: 'admin-1', email: 'a@test', isAdmin: true }, 3600);
  const leftover = mintSession({ memberId: 'mem-b', email: 'b@test' }, 3600);
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: null,
      referrerHost: 'alanranger-modules.vercel.app',
      boundMemberId: null,
      storedToken: leftover,
      adminReview: true,
      adminToken: admin
    }),
    { action: 'keep', token: admin }
  );
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: null,
      referrerHost: 'alanranger-modules.vercel.app',
      boundMemberId: null,
      storedToken: null,
      adminReview: true,
      adminToken: admin
    }),
    { action: 'keep', token: admin }
  );
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: null,
      referrerHost: 'alanranger-modules.vercel.app',
      boundMemberId: null,
      storedToken: null,
      adminReview: true,
      adminToken: null
    }),
    { action: 'stay' }
  );
});

test('admin tokens last 30 days by default; members stay 2 hours', () => {
  const admin = mintSession({ memberId: 'a', email: 'a@test', isAdmin: true });
  const member = mintSession({ memberId: 'm', email: 'm@test' });
  assert.ok(sessionMsLeft(admin) > (ADMIN_SESSION_TTL_SEC - 60) * 1000);
  assert.ok(sessionMsLeft(member) < (SESSION_TTL_SEC + 60) * 1000);
  assert.ok(sessionMsLeft(member) > (SESSION_TTL_SEC - 60) * 1000);
  assert.equal(readSession(admin).av, 1);
  assert.equal(readSession(member).isAdmin, false);
  assert.equal(adminSessionNeedsRenew(member), false);
  const almost = mintSession({ memberId: 'a', email: 'a@test', isAdmin: true }, 60);
  assert.equal(adminSessionNeedsRenew(almost), true);
  assert.ok(ADMIN_RENEW_BEFORE_MS > 6 * 24 * 60 * 60 * 1000);
});

test('handoff return allow-list is academy admin or member critique on the app origin', () => {
  assert.equal(isAllowedHandoffReturn('https://alanranger-modules.vercel.app/academy/admin/critiques/abc?batch=x'), true);
  assert.equal(isAllowedHandoffReturn('https://alanranger-modules.vercel.app/tools/photo-critique/abc'), true);
  assert.equal(isAllowedHandoffReturn('https://www.alanranger.com/academy/dashboard'), false);
});

test('resolveMemberToolSession keeps same-tab refresh when bound member matches', () => {
  const tok = mintSession({ memberId: 'mem-b', email: 'b@test' }, 3600);
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: null,
      referrerHost: '',
      boundMemberId: 'mem-b',
      storedToken: tok
    }),
    { action: 'keep', token: tok }
  );
  assert.deepEqual(
    resolveMemberToolSession({
      querySession: null,
      referrerHost: '',
      boundMemberId: null,
      storedToken: tok
    }),
    { action: 'keep', token: tok }
  );
});
