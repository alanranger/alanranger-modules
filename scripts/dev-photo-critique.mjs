import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { loadEnv } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root, { override: true });
process.env.CRITIQUE_MODEL = process.env.CRITIQUE_MODEL || 'mock';
process.env.CRITIQUE_SESSION_SECRET = process.env.CRITIQUE_SESSION_SECRET
  || process.env.MEMBERSTACK_SECRET_KEY
  || 'photo-critique-test-secret';
process.env.PORT = process.env.PORT || '3010';

const child = spawn('npx', ['next', 'dev', '-p', process.env.PORT], {
  cwd: root,
  env: process.env,
  stdio: 'inherit',
  shell: true
});
child.on('exit', (code) => process.exit(code ?? 0));
