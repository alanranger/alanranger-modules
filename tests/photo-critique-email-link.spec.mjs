/** Live: fresh-browser email-link landings. Needs EMAIL_LINK_FIXTURE json from verify. */
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const fixturePath = process.env.EMAIL_LINK_FIXTURE
  || path.join(process.cwd(), 'scripts/output/email-link-fixture.json');
const fixture = fs.existsSync(fixturePath)
  ? JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
  : null;

test.skip(!fixture, 'no EMAIL_LINK_FIXTURE');

for (const link of (fixture && fixture.links) || []) {
  for (const width of [1280, 375]) {
    test(`${link.name} ${width} lands without code prompt`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width, height: width === 375 ? 800 : 900 }
      });
      const page = await context.newPage();
      await page.goto(link.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(2500);
      const body = await page.locator('body').innerText();
      expect(body).not.toMatch(/Email me a code/i);
      if (link.expect) expect(body).toMatch(new RegExp(link.expect, 'i'));
      await context.close();
    });
  }
}

test('expired token keeps return-to on code sign-in', async ({ browser }) => {
  if (!fixture || !fixture.expiredHref) test.skip();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(fixture.expiredHref, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await expect(page.getByText(/Email me a code/i)).toBeVisible({ timeout: 20000 });
  expect(page.url()).toMatch(/parent=/);
  await context.close();
});
