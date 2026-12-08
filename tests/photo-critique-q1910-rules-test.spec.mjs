/**
 * Q1910 — Draft criteria + test_draft batch. Throwaway pw- rows only.
 * Live run spends Anthropic (half-price batch) on 2 photos. Does not make a draft live.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}
const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage } = require('../lib/photo-critique/storage.js');

const MEMBER = `pw-q1910-${crypto.randomUUID().slice(0, 8)}`;
const ADMIN_EMAIL = 'info@alanranger.com';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');
const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1910-rules-test-draft';
const LIVE = /alanranger-modules/.test(process.env.PLAYWRIGHT_BASE_URL || '');

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
fs.mkdirSync(SHOTS, { recursive: true });

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function adminTok() {
  return mintSession({ memberId: 'pw-q1910-admin', email: ADMIN_EMAIL, isAdmin: true });
}

async function saveWorkingSet(client, critiqueId, buf) {
  const kinds = [
    ['working', 'critique-working'],
    ['thumb', 'critique-thumbs'],
    ...Array.from({ length: 9 }, (_, i) => [`crop_${i}`, 'critique-working'])
  ];
  for (const [kind, bucket] of kinds) {
    const storage_path = `${critiqueId}/${kind}.jpg`;
    const { error } = await client.storage.from(bucket).upload(storage_path, buf, {
      contentType: 'image/jpeg',
      upsert: true
    });
    expect(error, error?.message || `upload ${kind}`).toBeFalsy();
    const { error: insErr } = await client.from('critique_images').insert({
      critique_id: critiqueId, kind, storage_path, bucket
    });
    expect(insErr, insErr?.message || `image row ${kind}`).toBeFalsy();
  }
}

async function seedOriginal(client, buf, n) {
  const patched = mockCritique({ intention: `pw-q1910 original ${n}`, genre: 'Landscape' });
  const { data, error } = await client.from('critiques').insert({
    member_id: MEMBER,
    source: 'test_batch',
    route: 'A',
    intention: `pw-q1910 original ${n}`,
    intention_source: 'own_upload',
    genre: 'Landscape',
    edited: false,
    status: 'complete',
    batch_label: 'pw-q1910-orig',
    critique: patched
  }).select('id').single();
  expect(error, error?.message || 'insert original').toBeFalsy();
  await saveWorkingSet(client, data.id, buf);
  await client.from('critique_reviews').insert({
    critique_id: data.id,
    verdict: 'partial',
    missed_notes: `pw-q1910 seed comment ${n}`,
    finding_marks: [{ mark: 'wrong', comment: 'pw seed mark' }],
    gap_tags: ['SEE'],
    is_worked_example: false,
    reviewed_by: 'pw-q1910'
  });
  return data.id;
}

async function wipe(draftId) {
  const client = sb();
  const { data: kids } = await client.from('critiques').select('id').eq('source', 'rules_test').eq('member_id', 'pw-q1910-admin');
  const { data: origs } = await client.from('critiques').select('id').eq('member_id', MEMBER);
  const ids = [...(kids || []), ...(origs || [])].map((r) => r.id);
  for (const id of ids) {
    await client.from('critique_reviews').delete().eq('critique_id', id);
    await deleteCritiqueAndStorage(client, id);
  }
  await client.from('critiques').delete().eq('member_id', MEMBER);
  await client.from('ms_members_cache').delete().eq('member_id', MEMBER);
  if (draftId) {
    const { data: live } = await client.from('critique_criteria_versions').select('id, is_live').eq('id', draftId).maybeSingle();
    if (live && !live.is_live) {
      await client.from('critique_criteria_versions').delete().eq('id', draftId);
    }
  }
}

test.beforeAll(async () => {
  await sb().from('ms_members_cache').upsert({
    member_id: MEMBER,
    email: `${MEMBER}@example.test`,
    plan_summary: { plan_type: 'annual', is_paid: true, status: 'ACTIVE' }
  }, { onConflict: 'member_id' });
});

test.afterAll(async () => {
  await wipe(null);
});

test('draft + 2-photo rules test compare and JSON export', async ({ page }) => {
  const client = sb();
  const token = adminTok();
  const buf = fs.readFileSync(fixture);
  const origIds = [await seedOriginal(client, buf, 1), await seedOriginal(client, buf, 2)];

  await page.addInitScript((tok) => {
    localStorage.setItem('ar_admin_session_ls', tok);
    sessionStorage.setItem('ar_admin_session', tok);
    sessionStorage.setItem('ar_critique_session', tok);
    localStorage.setItem('ar_critique_session_ls', tok);
  }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/academy/admin/critique-rules');
  await expect(page.getByRole('heading', { name: /Learning & rules/i })).toBeVisible({ timeout: 45000 });

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const before = await page.request.get('/api/admin/critique-rules', { headers });
  const beforeJson = await before.json();
  expect(before.ok(), JSON.stringify(beforeJson).slice(0, 200)).toBeTruthy();
  const liveBefore = beforeJson.kpis?.live_version;
  expect(liveBefore).toMatch(/v3\.4/);

  const { data: liveRow } = await client
    .from('critique_criteria_versions')
    .select('id, version_label, full_text')
    .eq('is_live', true)
    .maybeSingle();
  expect(liveRow?.version_label).toMatch(/v3\.4/);

  const create = await page.request.post('/api/admin/critique-rules', {
    headers,
    data: {
      action: 'create_draft',
      version_label: 'pw-draft',
      full_text: liveRow.full_text,
      notes: 'Q1910 throwaway copy of v3.4'
    }
  });
  const created = await create.json();
  expect(create.ok(), created.error || JSON.stringify(created).slice(0, 300)).toBeTruthy();
  const draftId = created.version?.id;
  expect(draftId).toBeTruthy();
  expect(created.version.is_live).toBeFalsy();
  expect(created.version.status).toBe('draft');

  try {
    const start = await page.request.post('/api/admin/critique-rules', {
      headers,
      data: { action: 'test_draft', criteria_version_id: draftId, critique_ids: origIds }
    });
    const started = await start.json();
    expect(start.ok(), started.error || JSON.stringify(started).slice(0, 400)).toBeTruthy();
    expect(started.batch_id).toBeTruthy();
    expect(started.count).toBe(2);

    let run;
    const deadline = Date.now() + 10 * 60 * 1000;
    while (Date.now() < deadline) {
      await page.request.post('/api/admin/critiques', {
        headers,
        data: { action: 'poll_batches', provider_id: started.provider_id || undefined }
      });
      const st = await page.request.get(
        `/api/admin/critique-rules?view=test_export&batch_id=${encodeURIComponent(started.batch_id)}`,
        { headers }
      );
      run = await st.json();
      if (run.run?.state === 'complete' || run.run?.state === 'failed') break;
      await page.waitForTimeout(8000);
    }
    expect(run?.run?.state, JSON.stringify(run?.run || run).slice(0, 400)).toBe('complete');
    expect(run.pairs?.length).toBe(2);

    const after = await page.request.get('/api/admin/critique-rules', { headers });
    const afterJson = await after.json();
    expect(afterJson.kpis?.live_version).toBe(liveBefore);

    await page.goto(`/academy/admin/critique-rules/compare?batch_id=${encodeURIComponent(started.batch_id)}`);
    await expect(page.getByTestId('rules-test-compare')).toBeVisible({ timeout: 45000 });
    await expect(page.getByTestId('rules-test-status')).toContainText(/complete/i);
    await page.screenshot({ path: path.join(SHOTS, 'compare-1440.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(SHOTS, 'compare-390.png'), fullPage: true });

    const cost = Number(run.run.cost_gbp_incl_vat || 0);
    fs.writeFileSync(path.join(SHOTS, 'export.json'), JSON.stringify(run, null, 2));
    fs.writeFileSync(path.join(SHOTS, 'cost.txt'), `cost_gbp_incl_vat=${cost}\nlive=${liveBefore}\nbatch=${started.batch_id}\n`);
    expect(LIVE ? cost : cost).toBeGreaterThanOrEqual(0);
  } finally {
    await wipe(draftId);
  }
});
