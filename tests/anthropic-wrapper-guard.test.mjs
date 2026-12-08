import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const guard = path.join(root, 'scripts', 'check-anthropic-wrapper.mjs');
const sneak = path.join(root, 'tests', '_tmp-anthropic-bypass.js');

function runGuard() {
  return spawnSync(process.execPath, [guard], { cwd: root, encoding: 'utf8' });
}

test('wrapper guard passes on the repo', () => {
  const r = runGuard();
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('wrapper guard fails on a direct SDK call, then passes once removed', () => {
  fs.writeFileSync(sneak, "const Anthropic = require('@anthropic-ai/sdk');\nnew Anthropic({ apiKey: 'x' });\n");
  try {
    const bad = runGuard();
    assert.notEqual(bad.status, 0);
    assert.match(String(bad.stderr || '') + String(bad.stdout || ''), /_tmp-anthropic-bypass/);
  } finally {
    fs.unlinkSync(sneak);
  }
  const good = runGuard();
  assert.equal(good.status, 0, good.stderr || good.stdout);
});
