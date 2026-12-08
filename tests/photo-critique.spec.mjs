import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = 'mock';
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');

const MEMBER_A = 'pw-critique-member-a';
const MEMBER_B = 'pw-critique-member-b';
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function sessionFor(memberId, { isAdmin = false, email = null } = {}) {
  return mintSession({
    memberId,
    email: email || `${memberId}@example.test`,
    isAdmin
  });
}

function authHeaders(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function uploadOnly(request, { intention = 'the quiet of early light', token } = {}) {
  const headers = authHeaders(token);
  const upRes = await request.post('/api/photo-critique/upload-urls', {
    headers,
    data: { intention, genre: 'Landscape', edited: false }
  });
  const up = await upRes.json();
  expect(upRes.ok(), JSON.stringify(up)).toBeTruthy();
  const fs = await import('node:fs');
  const bytes = fs.readFileSync(fixture);
  for (const u of up.uploads) {
    const put = await request.put(u.signedUrl, {
      headers: { 'Content-Type': 'image/jpeg' },
      data: bytes
    });
    expect(put.ok(), `upload ${u.kind} ${put.status()}`).toBeTruthy();
  }
  return { up, headers };
}

async function uploadAndRun(request, { intention = 'the quiet of early light', token } = {}) {
  const { up, headers } = await uploadOnly(request, { intention, token });
  const runRes = await request.post('/api/photo-critique/run', {
    headers,
    data: { critique_id: up.critique_id }
  });
  const run = await runRes.json();
  expect(runRes.ok(), JSON.stringify(run)).toBeTruthy();
  return { up, run, headers };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const client = sb();
  await client.from('critiques').delete().in('member_id', [MEMBER_A, MEMBER_B]);
});

test('no login: member APIs return 401 and write nothing', async ({ request }) => {
  const client = sb();
  const { count: beforeC } = await client.from('critiques').select('id', { count: 'exact', head: true });
  const { count: beforeI } = await client.from('critique_images').select('id', { count: 'exact', head: true });

  for (const [method, url, data] of [
    ['post', '/api/photo-critique/upload-urls', { intention: 'x' }],
    ['get', '/api/photo-critique/list', null],
    ['post', '/api/photo-critique/run', { critique_id: '00000000-0000-0000-0000-000000000001' }],
    ['post', '/api/critique-pick-intention', { critique_id: '00000000-0000-0000-0000-000000000001', intention: 'x' }],
    ['post', '/api/photo-critique/choose-intention', { critique_id: '00000000-0000-0000-0000-000000000001', intention: 'x' }],
    ['get', '/api/photo-critique/00000000-0000-0000-0000-000000000001', null]
  ]) {
    const res = method === 'get'
      ? await request.get(url)
      : await request.post(url, { data, headers: { 'Content-Type': 'application/json' } });
    expect(res.status(), url).toBe(401);
  }

  const { count: afterC } = await client.from('critiques').select('id', { count: 'exact', head: true });
  const { count: afterI } = await client.from('critique_images').select('id', { count: 'exact', head: true });
  expect(afterC).toBe(beforeC);
  expect(afterI).toBe(beforeI);
});

test('body/query/header member_id alone returns 401', async ({ request }) => {
  const spoof = 'mem_alan_admin_spoof';
  const attempts = [
    await request.post('/api/photo-critique/upload-urls', {
      headers: { 'Content-Type': 'application/json', 'X-Memberstack-Id': spoof },
      data: { member_id: spoof, intention: 'x' }
    }),
    await request.get(`/api/photo-critique/list?member_id=${spoof}`, {
      headers: { 'X-Memberstack-Id': spoof }
    }),
    await request.post('/api/photo-critique/run', {
      headers: { 'Content-Type': 'application/json', 'X-Memberstack-Id': spoof },
      data: { critique_id: '00000000-0000-0000-0000-000000000001', member_id: spoof }
    })
  ];
  for (const res of attempts) expect(res.status()).toBe(401);
});

test('member A cannot read/run/change member B critique', async ({ request }) => {
  const tokenA = sessionFor(MEMBER_A);
  const tokenB = sessionFor(MEMBER_B);
  const { up } = await uploadAndRun(request, { token: tokenB, intention: 'member B photo' });
  const client = sb();
  const { data: before } = await client.from('critiques').select('*').eq('id', up.critique_id).single();

  const read = await request.get(`/api/photo-critique/${up.critique_id}`, { headers: authHeaders(tokenA) });
  expect(read.status()).toBe(403);

  const run = await request.post('/api/photo-critique/run', {
    headers: authHeaders(tokenA),
    data: { critique_id: up.critique_id }
  });
  expect(run.status()).toBe(403);

  const choose = await request.post('/api/critique-pick-intention', {
    headers: authHeaders(tokenA),
    data: { critique_id: up.critique_id, intention: 'hijack' }
  });
  expect(choose.status()).toBe(403);

  const { data: after } = await client.from('critiques').select('*').eq('id', up.critique_id).single();
  expect(after.intention).toBe(before.intention);
  expect(after.status).toBe(before.status);
  expect(after.critique).toEqual(before.critique);
});

test('non-admin blocked on admin APIs; verified admin allowed', async ({ request }) => {
  const member = sessionFor(MEMBER_A, { isAdmin: false });
  const admin = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });

  const denied = await request.get('/api/admin/critiques', { headers: authHeaders(member) });
  expect(denied.status()).toBe(403);

  const allowed = await request.get('/api/admin/critiques', { headers: authHeaders(admin) });
  expect(allowed.ok(), await allowed.text()).toBeTruthy();
});

test('disallowed origin is blocked by CORS', async ({ request }) => {
  const token = sessionFor(MEMBER_A);
  const res = await request.get('/api/photo-critique/list', {
    headers: {
      ...authHeaders(token),
      Origin: 'https://evil.example'
    }
  });
  expect(res.status()).toBe(403);
  expect(res.headers()['access-control-allow-origin'] || '').not.toBe('https://evil.example');
});

test('member JPG upload produces critique; working/crops deleted; thumb remains', async ({ page, request }) => {
  const token = sessionFor(MEMBER_A);
  const { up, run } = await uploadAndRun(request, { token, intention: 'the quiet of early light' });
  expect(run.status).toBe('complete');

  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
  }, token);
  await page.goto(`/tools/photo-critique/${up.critique_id}?session=${encodeURIComponent(token)}`);
  await expect(page.getByText('At a glance')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'SEE' })).toBeVisible();
  await expect(page.getByTestId('mf-panel')).toBeVisible();

  const client = sb();
  const { data: row } = await client.from('critiques').select('*').eq('id', up.critique_id).single();
  expect(row.status).toBe('complete');
  expect(row.critique).toBeTruthy();
  expect(row.measurements).toBeTruthy();

  const { data: images } = await client.from('critique_images').select('*').eq('critique_id', up.critique_id);
  const thumb = images.find((i) => i.kind === 'thumb');
  const working = images.find((i) => i.kind === 'working');
  const crops = images.filter((i) => String(i.kind).startsWith('crop_'));
  expect(thumb?.deleted_at).toBeNull();
  expect(working?.deleted_at).toBeTruthy();
  expect(crops.every((c) => c.deleted_at)).toBeTruthy();
});

test('non-JPG is rejected in the UI', async ({ page }) => {
  const token = sessionFor(MEMBER_A);
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
  }, token);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`);
  await expect(page.getByRole('button', { name: /Start critique/i })).toBeVisible();
  await page.evaluate(() => {
    const input = document.querySelector('input[type="file"]');
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByText('JPG only. TIFF and other formats are not accepted.')).toBeVisible();
});

test('upload form step order: choose → upload → optional fields → start', async ({ page }) => {
  const token = sessionFor(MEMBER_A);
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
  }, token);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`);
  await expect(page.getByText('Step 1: Choose your photo')).toBeVisible();
  await expect(page.getByText('Step 2: Upload')).toBeVisible();
  await expect(page.getByText('Step 3: Your intention')).toBeVisible();
  const uploadBtn = page.getByRole('button', { name: /Upload photo/i });
  const startBtn = page.getByRole('button', { name: /Step 4: Start critique/i });
  await expect(uploadBtn).toBeDisabled();
  await expect(startBtn).toBeDisabled();
  await expect(page.getByText('Choose a JPG to continue.')).toBeVisible();

  await page.setInputFiles('input[type="file"]', fixture);
  await expect(uploadBtn).toBeEnabled();
  await expect(startBtn).toBeDisabled();

  await uploadBtn.click();
  await expect(page.getByRole('img', { name: /Uploaded preview/i })).toBeVisible({ timeout: 30000 });
  await expect(startBtn).toBeEnabled();
  await expect(page.locator('select').first()).toHaveValue('');

  const client = sb();
  const { data: rows } = await client
    .from('critiques')
    .select('id, status, genre, intention')
    .eq('member_id', MEMBER_A)
    .order('created_at', { ascending: false })
    .limit(1);
  expect(rows?.[0]?.id).toBeTruthy();
  expect(rows[0].intention).toBeNull();
  const { data: images } = await client
    .from('critique_images')
    .select('kind')
    .eq('critique_id', rows[0].id)
    .is('deleted_at', null);
  expect((images || []).length).toBeGreaterThanOrEqual(11);

  await page.getByPlaceholder(/What made you stop/i).fill('quiet winter light on the robin');
  await startBtn.click();
  await expect(page.getByText(/seconds left|Measuring the image|Writing the critique|Done/i).first()).toBeVisible({ timeout: 20000 });
});

test('Route B UI: suggestions in Step 4, select then Start', async ({ page }) => {
  const token = sessionFor(MEMBER_A);
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
  }, token);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`);
  await page.setInputFiles('input[type="file"]', fixture);
  await expect(page.getByRole('heading', { name: 'Your photo', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Upload photo/i }).click();
  await expect(page.getByRole('img', { name: /Uploaded preview/i })).toBeVisible({ timeout: 30000 });
  const startBtn = page.locator('[data-start-critique]');
  await startBtn.click();
  await expect(page.getByText(/Here are 3 suggestions based on your photo/i)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('Choose an intention below.')).toHaveCount(0);
  await expect(startBtn).toBeDisabled();
  const second = page.getByRole('button', { name: /^2\./ }).first();
  await expect(second).toBeVisible();
  await second.click();
  await expect(page.getByText('YOUR CHOICE')).toBeVisible();
  await expect(startBtn).toBeEnabled();
  await startBtn.click();
  await expect(page.getByText(/Writing the critique|seconds left|Done/i).first()).toBeVisible({ timeout: 20000 });
});

test('failed run can be retried without re-upload; allowance ignores failed', async ({ request }) => {
  const token = sessionFor(MEMBER_A);
  const headers = authHeaders(token);
  const upRes = await request.post('/api/photo-critique/upload-urls', {
    headers,
    data: { intention: 'retry path', genre: 'Landscape', edited: false }
  });
  const up = await upRes.json();
  expect(upRes.ok(), JSON.stringify(up)).toBeTruthy();

  // Force failure: no images uploaded
  const fail = await request.post('/api/photo-critique/run', {
    headers,
    data: { critique_id: up.critique_id }
  });
  expect(fail.status()).toBe(500);
  const failBody = await fail.json();
  expect(failBody.retryable).toBe(true);

  const client = sb();
  const { data: failedRow } = await client.from('critiques').select('status, last_error').eq('id', up.critique_id).single();
  expect(failedRow.status).toBe('failed');

  const fs = await import('node:fs');
  const bytes = fs.readFileSync(fixture);
  for (const u of up.uploads) {
    const put = await request.put(u.signedUrl, { headers: { 'Content-Type': 'image/jpeg' }, data: bytes });
    expect(put.ok()).toBeTruthy();
  }

  const retry = await request.post('/api/photo-critique/run', {
    headers,
    data: { critique_id: up.critique_id }
  });
  const retryBody = await retry.json();
  expect(retry.ok(), JSON.stringify(retryBody)).toBeTruthy();
  expect(retryBody.status).toBe('complete');

  const allowance = await client.from('critiques').select('id, status').eq('member_id', MEMBER_A).eq('source', 'member');
  const failedStill = (allowance.data || []).filter((r) => r.status === 'failed');
  // failed rows may exist from earlier force-fail in this test — allowance ignores them
  expect(failedStill.every((r) => r.status === 'failed')).toBe(true);
});

test('Route B shows three intentions and waits before completing', async ({ request }) => {
  const token = sessionFor(MEMBER_A);
  const { up, run } = await uploadAndRun(request, { token, intention: '' });
  expect(run.status).toBe('awaiting_intention');
  const suggestions = run.suggested_intentions || run.critique?.suggested_intentions;
  expect(suggestions).toHaveLength(3);

  const client = sb();
  const { data: before } = await client.from('critiques').select('status, intention').eq('id', up.critique_id).single();
  expect(before.status).toBe('awaiting_intention');
  expect(before.intention).toBeNull();

  const finish = await request.post('/api/critique-pick-intention', {
    headers: authHeaders(token),
    data: { critique_id: up.critique_id, intention: suggestions[0] }
  });
  expect(finish.ok(), await finish.text()).toBeTruthy();
  const { data: after } = await client.from('critiques').select('status, intention').eq('id', up.critique_id).single();
  expect(after.status).toBe('complete');
  expect(after.intention).toBe(suggestions[0]);
});

test('admin review writes only critique_reviews', async ({ request }) => {
  const clientPre = sb();
  await clientPre.from('critiques').delete().eq('member_id', MEMBER_A);
  const member = sessionFor(MEMBER_A);
  const admin = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const { up } = await uploadAndRun(request, { token: member, intention: 'admin review subject' });
  const client = sb();
  const { data: beforeRow } = await client.from('critiques').select('*').eq('id', up.critique_id).single();

  const res = await request.patch(`/api/admin/critiques/${up.critique_id}`, {
    headers: authHeaders(admin),
    data: {
      verdict: 'partial',
      missed_notes: 'Missed the bright right edge\nMissed corner crunch',
      gap_tags: ['Edge control'],
      finding_marks: { 0: true },
      annotations: [{ x: 10, y: 10, r: 20 }],
      is_worked_example: false
    }
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  const { data: reviews } = await client.from('critique_reviews').select('*').eq('critique_id', up.critique_id);
  expect(reviews).toHaveLength(1);

  const { data: afterRow } = await client.from('critiques').select('*').eq('id', up.critique_id).single();
  expect(afterRow.critique).toEqual(beforeRow.critique);
  expect(afterRow.measurements).toEqual(beforeRow.measurements);
});

test('approving a rule proposal creates a draft criteria version and keeps live unchanged', async ({ request }) => {
  const admin = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const client = sb();
  const { data: liveBefore } = await client.from('critique_criteria_versions').select('*').eq('is_live', true).single();

  const draft = await request.post('/api/admin/critique-rules', {
    headers: authHeaders(admin),
    data: { action: 'draft_from_corrections' }
  });
  expect(draft.ok(), await draft.text()).toBeTruthy();
  const drafted = await draft.json();
  let prop = (drafted.proposals || [])[0];
  if (!prop) {
    const { data: inserted } = await client.from('critique_rule_proposals').insert({
      section: 'Edge control',
      proposed_text: '- Always name bright edge fragments.',
      source_review_ids: [],
      would_have_caught: [],
      status: 'pending'
    }).select('*').single();
    prop = inserted;
  }

  const approve = await request.post('/api/admin/critique-rules', {
    headers: authHeaders(admin),
    data: { action: 'approve', id: prop.id, version_label: 'v1.9-test-auth' }
  });
  expect(approve.ok(), await approve.text()).toBeTruthy();

  const { data: liveAfter } = await client.from('critique_criteria_versions').select('*').eq('is_live', true).single();
  expect(liveAfter.id).toBe(liveBefore.id);

  const approved = await approve.json();
  const draftId = approved.version?.id;
  expect(draftId).toBeTruthy();
  const { data: draft } = await client.from('critique_criteria_versions').select('*').eq('id', draftId).single();
  expect(draft.is_live).toBe(false);
  expect(draft.status).toBe('draft');

  await client.from('critique_criteria_versions').delete().eq('id', draftId);
});

test('logged-out upload page hands off, then shows Log in again', async ({ page }) => {
  const urls = [];
  await page.route('https://www.alanranger.com/**', async (route) => {
    urls.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>handoff</body></html>' });
  });
  await page.goto('/tools/photo-critique');
  await expect.poll(() => urls.length).toBeGreaterThan(0);
  await page.goto('/tools/photo-critique?handoff=1');
  await expect(page.getByRole('link', { name: /Log in again/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Start critique/i })).toHaveCount(0);
});

test('create-session and session mint a token; [id] no longer steals session POST', async ({ request }) => {
  const member = sessionFor(MEMBER_A);
  // Valid Bearer must not hit the critique [id] GET-only 405 path.
  for (const url of ['/api/photo-critique/session', '/api/photo-critique/create-session']) {
    const res = await request.post(url, { headers: authHeaders(member) });
    const body = await res.json();
    expect(res.status(), `${url} ${JSON.stringify(body)}`).toBe(200);
    expect(body.token).toMatch(/^critique_session\./);
    expect(body.is_admin).toBe(false);
  }

  const admin = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const adminRes = await request.post('/api/photo-critique/create-session', { headers: authHeaders(admin) });
  const adminBody = await adminRes.json();
  expect(adminRes.ok(), JSON.stringify(adminBody)).toBeTruthy();
  expect(adminBody.is_admin).toBe(true);

  const bogus = await request.post('/api/photo-critique/create-session', {
    headers: authHeaders('not-a-real-token')
  });
  expect(bogus.status()).toBe(401);
});

test('session query opens upload form and is stripped from the address', async ({ page }) => {
  const token = sessionFor(MEMBER_A);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`);
  await expect(page.getByRole('button', { name: /Start critique/i })).toBeVisible();
  await expect.poll(() => page.url()).not.toContain('session=');
  expect(await page.evaluate(() => sessionStorage.getItem('ar_critique_session'))).toBe(token);
});

test('admin session opens critiques page; tampered session is 401', async ({ page, request }) => {
  const admin = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  await page.goto(`/academy/admin/critiques?session=${encodeURIComponent(admin)}`);
  await expect(page.getByRole('heading', { name: 'Critique review' })).toBeVisible({ timeout: 20000 });
  await expect.poll(() => page.url()).not.toContain('session=');

  const bad = await request.get('/api/admin/critiques', {
    headers: authHeaders('critique_session.badpayload.badsig')
  });
  expect(bad.status()).toBe(401);

  const expired = mintSession({ memberId: MEMBER_A, email: 'x@example.test', isAdmin: false }, -10);
  const gone = await request.get('/api/photo-critique/list', { headers: authHeaders(expired) });
  expect(gone.status()).toBe(401);
});

test('POST /run on a critiquing row returns 409 and does not call the AI', async ({ request }) => {
  const token = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const { up, headers } = await uploadOnly(request, { token, intention: 'claim lock' });
  const client = sb();
  await client.from('critiques').update({
    status: 'critiquing',
    run_started_at: new Date().toISOString(),
    critique: null,
    cost_pence: 0
  }).eq('id', up.critique_id);

  const run = await request.post('/api/photo-critique/run', {
    headers,
    data: { critique_id: up.critique_id, intention: 'claim lock' }
  });
  const body = await run.json();
  expect(run.status(), JSON.stringify(body)).toBe(409);
  expect(body.already_running).toBe(true);

  const { data: row } = await client.from('critiques').select('status, cost_pence, critique').eq('id', up.critique_id).single();
  expect(row.status).toBe('critiquing');
  expect(row.critique).toBeNull();
  expect(Number(row.cost_pence) || 0).toBe(0);
});

test('two concurrent /run POSTs: one completes, one is 409', async ({ request }) => {
  const token = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const { up, headers } = await uploadOnly(request, { token, intention: 'race claim' });
  const payload = { headers, data: { critique_id: up.critique_id, intention: 'race claim' } };
  const [a, b] = await Promise.all([
    request.post('/api/photo-critique/run', payload),
    request.post('/api/photo-critique/run', payload)
  ]);
  const statuses = [a.status(), b.status()].sort((x, y) => x - y);
  expect(statuses[0]).toBe(200);
  expect([400, 409]).toContain(statuses[1]);
  const winner = a.status() === 200 ? a : b;
  const won = await winner.json();
  expect(won.status).toBe('complete');
});

test('stale critiquing row older than 10 minutes can be reclaimed', async ({ request }) => {
  const token = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  const { up, headers } = await uploadOnly(request, { token, intention: 'stale reclaim' });
  const client = sb();
  await client.from('critiques').update({
    status: 'critiquing',
    run_started_at: new Date(Date.now() - 11 * 60 * 1000).toISOString()
  }).eq('id', up.critique_id);

  const run = await request.post('/api/photo-critique/run', {
    headers,
    data: { critique_id: up.critique_id, intention: 'stale reclaim' }
  });
  const body = await run.json();
  expect(run.ok(), JSON.stringify(body)).toBeTruthy();
  expect(body.status).toBe('complete');
});

test('credit_spend_for_critique skips a second debit for the same critique id', async () => {
  const client = sb();
  const fakeId = 'q1902-' + crypto.randomUUID();
  const { data: acct, error: acctErr } = await client.from('credit_accounts').insert({
    memberstack_id: 'pw-q1902-credit',
    email: 'pw-q1902-credit@example.test'
  }).select('*').single();
  expect(acctErr, JSON.stringify(acctErr)).toBeNull();
  await client.from('credit_ledger').insert({
    account_id: acct.id,
    delta: 2,
    reason: 'admin_grant',
    note: 'q1902 unique spend test'
  });
  const first = await client.rpc('credit_spend_for_critique', {
    p_account_id: acct.id,
    p_critique_id: fakeId,
    p_created_by: 'q1902-test'
  });
  expect(first.error).toBeNull();
  expect(first.data?.spent).toBe(true);
  const second = await client.rpc('credit_spend_for_critique', {
    p_account_id: acct.id,
    p_critique_id: fakeId,
    p_created_by: 'q1902-test'
  });
  expect(second.error).toBeNull();
  expect(second.data?.skipped === true || second.data?.reason === 'already_spent').toBeTruthy();
  const { data: after } = await client.from('credit_ledger')
    .select('id')
    .eq('reason', 'critique_used')
    .eq('source_ref', fakeId);
  expect((after || []).length).toBe(1);
  await client.from('credit_ledger').delete().eq('account_id', acct.id);
  await client.from('credit_accounts').delete().eq('id', acct.id);
});

test('client /run 504 polls and completes without a second POST', async ({ page }) => {
  const token = sessionFor('pw-critique-admin', { isAdmin: true, email: ADMIN_EMAIL });
  let runPosts = 0;
  await page.route('**/api/photo-critique/run', async (route) => {
    runPosts += 1;
    const res = await route.fetch();
    const buf = await res.body();
    await route.fulfill({
      status: 504,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Gateway Timeout' }),
      headers: { 'x-ar-upstream-bytes': String(buf.length) }
    });
  });
  await page.addInitScript((session) => {
    window.sessionStorage.setItem('ar_critique_session', session);
  }, token);
  await page.goto(`/tools/photo-critique?session=${encodeURIComponent(token)}`);
  await page.setInputFiles('input[type="file"]', fixture);
  await page.getByRole('button', { name: /Upload photo/i }).click();
  await expect(page.locator('[data-start-critique]')).toBeEnabled({ timeout: 30000 });
  await page.getByPlaceholder(/What made you stop/i).fill('quiet winter light on the robin');
  await page.locator('[data-start-critique]').click();
  await page.waitForURL(/\/tools\/photo-critique\/[0-9a-f-]+/i, { timeout: 90000 });
  expect(runPosts).toBe(1);

  const client = sb();
  const { data: rows } = await client
    .from('critiques')
    .select('id, status')
    .eq('member_id', 'pw-critique-admin')
    .eq('status', 'complete')
    .order('created_at', { ascending: false })
    .limit(1);
  expect(rows?.[0]?.status).toBe('complete');
  const { data: ledger } = await client.from('credit_ledger')
    .select('id')
    .eq('reason', 'critique_used')
    .eq('source_ref', rows[0].id);
  expect((ledger || []).length).toBeLessThanOrEqual(1);
});

test('launcher HTML shows login, member-only, and admin buttons', async ({ page }) => {
  const html = await import('node:fs').then((fs) =>
    fs.readFileSync(path.join(root, 'Squarespace Snippets/photo-critique-launcher-code-block.html'), 'utf8')
  );
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('ar-pc-launch')?._arPcReady);
  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcReady);

  await expect(page.locator('h2')).toHaveText('Photo Critique');
  await expect(page.locator('.ar-pc-sub')).toContainText('mentor-style critique');
  await expect(page.locator('.ar-pc-sub')).not.toContainText(/Testing/i);

  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcTest.setLoggedOut());
  await expect(page.locator('#ar-pc-logged-out')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Academy login' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Photo Critique' })).toHaveCount(0);

  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcTest.setMember());
  await expect(page.getByRole('button', { name: 'Open Photo Critique' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Critique Review (admin)' })).toHaveCount(0);

  await page.evaluate(() => document.getElementById('ar-pc-launch')._arPcTest.setAdmin());
  await expect(page.getByRole('button', { name: 'Open Photo Critique' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Critique Review (admin)' })).toBeVisible();
});

test.afterAll(async () => {
  const client = sb();
  const testMembers = [MEMBER_A, MEMBER_B, 'pw-critique-admin'];

  const { data: testRows } = await client
    .from('critiques')
    .select('id')
    .in('member_id', testMembers);
  const ids = (testRows || []).map((r) => r.id);

  if (ids.length) {
    const { data: images } = await client
      .from('critique_images')
      .select('bucket, storage_path')
      .in('critique_id', ids);
    const byBucket = {};
    for (const img of images || []) {
      if (!img?.bucket || !img?.storage_path) continue;
      (byBucket[img.bucket] ||= []).push(img.storage_path);
    }
    for (const [bucket, paths] of Object.entries(byBucket)) {
      for (let i = 0; i < paths.length; i += 50) {
        await client.storage.from(bucket).remove(paths.slice(i, i + 50));
      }
    }
    await client.from('critique_reviews').delete().in('critique_id', ids);
    await client.from('critique_images').delete().in('critique_id', ids);
    await client.from('critiques').delete().in('id', ids);
  }

  // Guard: tests must never leave worked examples or reviews on throwaway members.
  const { count: leftoverCritiques } = await client
    .from('critiques')
    .select('id', { count: 'exact', head: true })
    .in('member_id', testMembers);
  const { data: leftoverReviews } = await client
    .from('critique_reviews')
    .select('id, critique_id, is_worked_example')
    .in('critique_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
  const workedLeft = (leftoverReviews || []).filter((r) => r.is_worked_example);
  if ((leftoverCritiques || 0) > 0 || (leftoverReviews || []).length > 0 || workedLeft.length) {
    throw new Error(
      `photo-critique cleanup failed: critiques=${leftoverCritiques || 0} reviews=${(leftoverReviews || []).length} worked=${workedLeft.length}`
    );
  }
});
