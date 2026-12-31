import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: /academy-dashboard-(left-nav|lapsed-paid-q1231|exam-tiles-q1231|v271-faults-q1231|v273-nav-header-q1231|v274-header-path-q1231)\.spec\.mjs$/,
  timeout: 120000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { headless: true }
});
