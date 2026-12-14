import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { countDistinctActiveDays } = require(path.join(root, "lib/academy-longevity-stats.js"));
const { fetchGateActiveDays } = require(path.join(root, "lib/academy-first14-active-days.js"));

test("countDistinctActiveDays counts calendar days not event rows", () => {
  assert.equal(
    countDistinctActiveDays([
      { created_at: "2026-02-06T13:00:00Z" },
      { created_at: "2026-02-06T22:00:00Z" },
      { created_at: "2026-12-14T11:03:00Z" },
      { created_at: "2026-12-13T18:04:00Z" },
    ]),
    3
  );
});

test("fetchGateActiveDays is degraded without a start date", async () => {
  const out = await fetchGateActiveDays({}, "mem_x", null);
  assert.deepEqual(out, { activeDays: 0, engagementDegraded: true });
});

test("fetchGateActiveDays counts days after the old 14-day trial window", async () => {
  const rows = [
    { created_at: "2026-02-06T13:14:00.000Z" },
    { created_at: "2026-02-21T10:00:00.000Z" },
    { created_at: "2026-12-14T11:03:00.000Z" },
  ];
  const supabase = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        gte() {
          return this;
        },
        order() {
          return this;
        },
        range() {
          return Promise.resolve({ data: rows, error: null });
        },
      };
    },
  };
  const out = await fetchGateActiveDays(supabase, "mem_x", "2026-02-06T13:13:59Z");
  assert.equal(out.engagementDegraded, false);
  assert.equal(out.activeDays, 3);
});
