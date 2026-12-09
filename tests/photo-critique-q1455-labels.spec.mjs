import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const { membershipCritiqueCopy } = require('../lib/photo-critique/critique-copy.js');

const SHOTS = 'C:/Users/alan/Google Drive/Claude shared resources/Cursor Outputs for Claude/1455-critique-labels';
fs.mkdirSync(SHOTS, { recursive: true });

const BUY = 'https://www.alanranger.com/academy/photo-critique-review?return=https%3A%2F%2Falanranger-modules.vercel.app%2Ftools%2Fphoto-critique%3Fbuy%3D1';

const CASES = [
  {
    name: 'ruby-trial-packs',
    allowance: {
      plan: 'trial', left: 6, remaining: 1, monthly_left: 1, purchased_left: 5,
      allowance: 1, annual_allowance: 2, pack_expires_label: '9 Dec 2027'
    }
  },
  {
    name: 'annual-no-packs',
    allowance: { plan: 'annual', left: 2, monthly_left: 2, remaining: 2, purchased_left: 0, allowance: 2 }
  },
  {
    name: 'annual-packs',
    allowance: { plan: 'annual', left: 7, monthly_left: 2, remaining: 2, purchased_left: 5, allowance: 2 }
  },
  {
    name: 'trial-no-packs',
    allowance: { plan: 'trial', left: 1, monthly_left: 1, remaining: 1, purchased_left: 0, allowance: 1 }
  },
  {
    name: 'none-packs',
    allowance: {
      plan: 'none', left: 5, monthly_left: 0, remaining: 0, purchased_left: 5,
      allowance: 0, pack_expires_label: '9 Dec 2027'
    }
  },
  {
    name: 'none-zero',
    allowance: { plan: 'none', left: 0, monthly_left: 0, remaining: 0, purchased_left: 0, allowance: 0 }
  }
];

function cardHtml(copy) {
  const link = copy.linkLabel
    ? `<a href="${copy.linkHref || '#'}" style="color:inherit;font-weight:700">${copy.linkLabel}</a>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8">
<style>
body{margin:0;background:#111;font-family:Arial,Helvetica,sans-serif}
.card{padding:24px;color:#eee;font-size:16px}
.label{color:rgba(245,158,11,0.95);font-weight:700}
.value{color:rgba(245,158,11,0.95);font-weight:700}
</style></head>
<body><div class="card"><span class="label">Photo Critiques:</span> <span class="value">${copy.text}${link}</span></div></body></html>`;
}

test('Q1455 membership line fixtures desktop and 390', async ({ page }) => {
  for (const row of CASES) {
    const copy = membershipCritiqueCopy(row.allowance, BUY);
    await page.setContent(cardHtml(copy), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.value')).toContainText(/left|buy a pack/i);
    await page.setViewportSize({ width: 1440, height: 200 });
    await page.screenshot({ path: path.join(SHOTS, `ms-${row.name}-1440.png`) });
    await page.setViewportSize({ width: 390, height: 200 });
    await page.screenshot({ path: path.join(SHOTS, `ms-${row.name}-390.png`) });
  }
  const ruby = membershipCritiqueCopy(CASES[0].allowance, BUY);
  expect(ruby.text).toBe('6 left — 1 free (trial) + 5 from your packs');
});
