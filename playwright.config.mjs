import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { loadEnv } from './scripts/load-env.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = process.env.CRITIQUE_MODEL || 'mock';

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
    command: 'npx next dev -p 3010',
    url: 'http://127.0.0.1:3010/tools/photo-critique',
    reuseExistingServer: false,
    timeout: 180000,
    env: {
      ...process.env,
      CRITIQUE_MODEL: 'mock',
      PORT: '3010'
    }
  }
});
