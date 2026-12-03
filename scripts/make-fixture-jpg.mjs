import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'tests/fixtures');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'sample.jpg');
await sharp({
  create: {
    width: 1600,
    height: 1200,
    channels: 3,
    background: { r: 40, g: 60, b: 90 }
  }
})
  .jpeg({ quality: 90 })
  .composite([{
    input: Buffer.from(
      `<svg width="400" height="300"><rect width="400" height="300" fill="#e57200"/><text x="40" y="160" font-size="48" fill="#fff">Sample</text></svg>`
    ),
    top: 450,
    left: 600
  }])
  .toFile(out);
console.log('wrote', out);
