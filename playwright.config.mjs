import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { loadEnv } from './scripts/load-env.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = process.env.CRITIQUE_MODEL || 'mock';
process.env.CRITIQUE_SESSION_SECRET = process.env.CRITIQUE_SESSION_SECRET
  || process.env.MEMBERSTACK_SECRET_KEY
  || 'photo-critique-test-secret';

export default defineConfig({
  testDir: 'tests',
  timeout: 180000,
  expect: { timeout: 30000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3010',
    headless: true
  },
  webServer: {
    command: 'node scripts/dev-photo-critique.mjs',
    url: 'http://127.0.0.1:3010/tools/photo-critique',
    reuseExistingServer: true,
    timeout: 180000
  }
});
