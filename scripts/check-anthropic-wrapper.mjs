/**
 * Fail the build if anything besides anthropic-logged.js talks to Anthropic.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOW = new Set([
  path.join('lib', 'photo-critique', 'anthropic-logged.js'),
  path.join('scripts', 'check-anthropic-wrapper.mjs'),
  path.join('tests', 'anthropic-wrapper-guard.test.mjs')
]);
const SKIP_DIR = new Set(['node_modules', '.next', 'test-results', 'outputs', '.git']);
const EXT = new Set(['.js', '.mjs', '.cjs', '.ts']);
const PATTERNS = [
  /new\s+Anthropic\s*\(/,
  /require\(\s*['"]@anthropic-ai\/sdk['"]\s*\)/,
  /from\s+['"]@anthropic-ai\/sdk['"]/,
  /https:\/\/api\.anthropic\.com/
];

function walk(dir, acc) {
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    if (name.name.startsWith('.')) continue;
    const full = path.join(dir, name.name);
    if (name.isDirectory()) {
      if (SKIP_DIR.has(name.name) || name.name === 'output') continue;
      walk(full, acc);
      continue;
    }
    if (!EXT.has(path.extname(name.name))) continue;
    acc.push(full);
  }
  return acc;
}

function rel(file) {
  return path.relative(root, file);
}

export function findBypassFiles(extraRoot) {
  const hits = [];
  const files = walk(extraRoot || root, []);
  for (const file of files) {
    const key = rel(file);
    if (ALLOW.has(key)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const pat of PATTERNS) {
      if (pat.test(text)) {
        hits.push(key);
        break;
      }
    }
  }
  return hits;
}

const hits = findBypassFiles();
if (hits.length) {
  console.error('Direct Anthropic SDK/API usage outside lib/photo-critique/anthropic-logged.js:');
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log('anthropic-wrapper check ok');
