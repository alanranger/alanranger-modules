import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from '../scripts/load-env.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
if (!process.env.CRITIQUE_SESSION_SECRET) {
  process.env.CRITIQUE_SESSION_SECRET = process.env.MEMBERSTACK_SECRET_KEY || 'photo-critique-test-secret';
}

const require = createRequire(import.meta.url);
const { mintSession } = require('../lib/photo-critique/member-auth.js');
const { mockCritique } = require('../lib/photo-critique/schema.js');
const { deleteCritiqueAndStorage, saveDisplayCopy } = require('../lib/photo-critique/storage.js');

const fixture = path.join(root, 'tests/fixtures/sample.jpg');
export const shots = path.join(
  'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/2333-login-handoff'
);

function sb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function createQ2333Suite() {
  const member = `pw-q2333-${crypto.randomUUID().slice(0, 8)}`;
  const mint = (ttlSec) => mintSession({ memberId: member, email: `${member}@example.test` }, ttlSec);

  async function seedComplete() {
    const client = sb();
    const patched = mockCritique({ intention: 'the quiet of early light', genre: 'Landscape' });
    const { data, error } = await client.from('critiques').insert({
      member_id: member,
      source: 'test_batch',
      route: 'A',
      intention: 'the quiet of early light',
      genre: 'Landscape',
      edited: false,
      status: 'complete',
      critique: patched
    }).select('id').single();
    expect(error, error?.message || 'insert').toBeFalsy();
    await saveDisplayCopy(client, data.id, fs.readFileSync(fixture));
    return data.id;
  }

  async function cleanup() {
    const client = sb();
    const { data: rows } = await client.from('critiques').select('id').eq('member_id', member);
    for (const r of rows || []) await deleteCritiqueAndStorage(client, r.id);
  }

  async function interceptLauncher(page, hops, opts = {}) {
    await page.route('https://www.alanranger.com/**', async (route) => {
      const reqUrl = route.request().url();
      hops.push(reqUrl);
      const url = new URL(reqUrl);
      if (/photo-critique-review/i.test(url.pathname)) {
        const ret = url.searchParams.get('return');
        expect(ret).toBeTruthy();
        const dest = new URL(ret);
        const appOrigin = (process.env.PLAYWRIGHT_BASE_URL || process.env.NEXT_PUBLIC_APP_ORIGIN || 'http://127.0.0.1:3010').replace(/\/$/, '');
        if (dest.origin !== appOrigin) {
          dest.protocol = new URL(appOrigin).protocol;
          dest.host = new URL(appOrigin).host;
        }
        const tok = mint(7200);
        dest.searchParams.delete('session');
        if (!opts.hashOnly) dest.searchParams.set('session', tok);
        dest.hash = `ar_s=${encodeURIComponent(tok)}`;
        const loc = dest.toString().replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<html><head><meta http-equiv="refresh" content="0;url=${loc}"></head><body></body></html>`
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html><body>academy</body></html>'
      });
    });
  }

  async function assertNoTokenLeak(page) {
    const body = await page.locator('body').innerText();
    expect(body).not.toMatch(/critique_session\./);
    expect(page.url()).not.toMatch(/session=/);
    expect(page.url()).not.toMatch(/critique_session\./);
  }

  function launcherReturnHops(hops) {
    return hops.filter((h) => {
      try {
        return /photo-critique-review/i.test(new URL(h).pathname)
          && new URL(h).searchParams.has('return');
      } catch (_e) {
        return false;
      }
    });
  }

  return { member, mint, seedComplete, cleanup, interceptLauncher, assertNoTokenLeak, launcherReturnHops };
}