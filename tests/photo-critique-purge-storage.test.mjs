import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { purgeCritiqueStorage } = require('../lib/photo-critique/storage.js');

function fakeSb(files) {
  const images = [{ id: 'img1' }];
  return {
    storage: {
      from(bucket) {
        return {
          async list(prefix) {
            const names = new Set();
            const folders = new Set();
            for (const p of files[bucket] || []) {
              if (!p.startsWith(`${prefix}/`)) continue;
              const rest = p.slice(prefix.length + 1);
              const slash = rest.indexOf('/');
              if (slash < 0) names.add(rest);
              else folders.add(rest.slice(0, slash));
            }
            return {
              data: [
                ...[...folders].map((name) => ({ name, id: null, metadata: null })),
                ...[...names].map((name) => ({ name, id: 'file', metadata: { size: 1 } }))
              ]
            };
          },
          async remove(paths) {
            files[bucket] = (files[bucket] || []).filter((p) => !paths.includes(p));
            return {};
          }
        };
      }
    },
    from(table) {
      return {
        delete() {
          return {
            eq() {
              if (table === 'critique_images') images.length = 0;
              return {};
            }
          };
        }
      };
    },
    _images: images
  };
}

test('purgeCritiqueStorage removes working, thumbs and nested crop thumbs', async () => {
  const files = {
    'critique-working': ['abc/working.jpg', 'abc/crop_0.jpg'],
    'critique-thumbs': ['abc/thumb.jpg', 'abc/display.jpg', 'abc/thumbs/crop_thumb_0-top-left.jpg']
  };
  const sb = fakeSb(files);
  const removed = await purgeCritiqueStorage(sb, 'abc');
  assert.equal(files['critique-working'].length, 0);
  assert.equal(files['critique-thumbs'].length, 0);
  assert.equal(sb._images.length, 0);
  assert.ok(removed.some((r) => r.path.endsWith('crop_thumb_0-top-left.jpg')));
});
