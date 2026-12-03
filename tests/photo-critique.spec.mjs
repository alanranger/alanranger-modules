import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = 'mock';

const MEMBER = 'pw-photo-critique-member';
const fixture = path.join(root, 'tests/fixtures/sample.jpg');

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function uploadAndRun(request, { intention = 'the quiet of early light', memberId = MEMBER } = {}) {
  const headers = { 'Content-Type': 'application/json', 'X-Memberstack-Id': memberId };
  const upRes = await request.post('/api/photo-critique/upload-urls', {
    headers,
    data: { member_id: memberId, intention, genre: 'Landscape', edited: false }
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
  await client.from('critiques').delete().eq('member_id', MEMBER);
});

test('member JPG upload produces critique; working/crops deleted; thumb remains', async ({ page, request }) => {
  await page.addInitScript((id) => {
    window.$memberstackDom = {
      getMemberCookie: async () => null,
      getCurrentMember: async () => ({ data: { id } })
    };
  }, MEMBER);

  const { up, run } = await uploadAndRun(request, { intention: 'the quiet of early light' });
  expect(run.status).toBe('complete');

  await page.goto(`/tools/photo-critique/${up.critique_id}?member_id=${MEMBER}`);
  await expect(page.getByText('At a glance')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'SEE' })).toBeVisible();
  await page.getByRole('button', { name: 'Yes' }).click();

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
  await page.goto('/tools/photo-critique');
  await page.evaluate(() => {
    const input = document.querySelector('input[type="file"]');
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('text=JPG only')).toBeVisible();
});

test('Route B shows three intentions and waits before completing', async ({ request }) => {
  const { up, run } = await uploadAndRun(request, { intention: '' });
  expect(run.status).toBe('awaiting_intention');
  const suggestions = run.suggested_intentions || run.critique?.suggested_intentions;
  expect(suggestions).toHaveLength(3);

  const client = sb();
  const { data: before } = await client.from('critiques').select('status, intention').eq('id', up.critique_id).single();
  expect(before.status).toBe('awaiting_intention');
  expect(before.intention).toBeNull();

  const finish = await request.post('/api/photo-critique/choose-intention', {
    headers: { 'Content-Type': 'application/json', 'X-Memberstack-Id': MEMBER },
    data: { critique_id: up.critique_id, intention: suggestions[0] }
  });
  expect(finish.ok(), await finish.text()).toBeTruthy();
  const { data: after } = await client.from('critiques').select('status, intention').eq('id', up.critique_id).single();
  expect(after.status).toBe('complete');
  expect(after.intention).toBe(suggestions[0]);
});

test('admin review writes only critique_reviews', async ({ request }) => {
  const { up } = await uploadAndRun(request, { intention: 'admin review subject' });
  const client = sb();
  const { data: beforeRow } = await client.from('critiques').select('*').eq('id', up.critique_id).single();

  const res = await request.patch(`/api/admin/critiques/${up.critique_id}`, {
    headers: {
      'Content-Type': 'application/json',
      Referer: 'http://127.0.0.1:3010/academy/admin/critiques'
    },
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

test('approving a rule proposal creates a new live criteria version and keeps the old one', async ({ request }) => {
  const client = sb();
  const { data: liveBefore } = await client.from('critique_criteria_versions').select('*').eq('is_live', true).single();

  const draft = await request.post('/api/admin/critique-rules', {
    headers: {
      'Content-Type': 'application/json',
      Referer: 'http://127.0.0.1:3010/academy/admin/critique-rules'
    },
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
    headers: {
      'Content-Type': 'application/json',
      Referer: 'http://127.0.0.1:3010/academy/admin/critique-rules'
    },
    data: { action: 'approve', id: prop.id, version_label: 'v1.9-test' }
  });
  expect(approve.ok(), await approve.text()).toBeTruthy();

  const { data: liveAfter } = await client.from('critique_criteria_versions').select('*').eq('is_live', true).single();
  expect(liveAfter.id).not.toBe(liveBefore.id);
  expect(liveAfter.is_live).toBe(true);

  const { data: old } = await client.from('critique_criteria_versions').select('*').eq('id', liveBefore.id).single();
  expect(old.is_live).toBe(false);

  // Restore original live version for the project.
  await client.from('critique_criteria_versions').update({ is_live: false }).eq('is_live', true);
  await client.from('critique_criteria_versions').update({ is_live: true }).eq('id', liveBefore.id);
});

test('non-admin cannot open admin critique APIs', async ({ request }) => {
  const res = await request.get('/api/admin/critiques', {
    headers: { 'X-Memberstack-Id': 'random-non-admin' }
  });
  expect(res.status()).toBe(403);
});
