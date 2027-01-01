/**
 * Academy trial soft opt-in: grant once, unsubscribe always wins, never re-add.
 * Run: node --test tests/academy-soft-optin.test.mjs
 */
import { createRequire } from "module";
import test from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const {
  SOURCE,
  grantOnTrialSignup,
  revokePermanent,
  filterSendable,
} = require(path.join(root, "lib/academySoftOptin.js"));

function memDb(seed = []) {
  const rows = new Map(seed.map((r) => [r.member_id, { ...r }]));
  function from(table) {
    if (table !== "academy_soft_optin") throw new Error(table);
    const state = { filters: {}, patch: null, insert: null };
    const api = {
      select() { return api; },
      eq(k, v) { state.filters[k] = v; return api; },
      ilike(k, v) { state.filters[k] = String(v).toLowerCase(); return api; },
      in(k, vals) { state.filters[k] = new Set(vals); return api; },
      maybeSingle: async () => {
        const row = [...rows.values()].find((r) => match(r, state.filters)) || null;
        return { data: row, error: null };
      },
      upsert: async (row) => {
        rows.set(row.member_id, { ...row });
        return { error: null };
      },
      update(patch) { state.patch = patch; return api; },
      async then(resolve, reject) {
        try { resolve(await run()); } catch (err) { reject(err); }
      },
    };
    async function run() {
      if (state.patch) {
        const changed = [];
        for (const [id, r] of rows) {
          if (!match(r, state.filters)) continue;
          rows.set(id, { ...r, ...state.patch });
          changed.push({ member_id: id });
        }
        return { data: changed, error: null };
      }
      const data = [...rows.values()].filter((r) => match(r, state.filters)).map((r) => ({ member_id: r.member_id }));
      return { data, error: null };
    }
    api.select = () => api;
    return api;
  }
  return { from, rows };
}

function match(row, filters) {
  for (const [k, v] of Object.entries(filters)) {
    if (v instanceof Set) {
      if (!v.has(row[k])) return false;
      continue;
    }
    if (k === "email" && String(row.email || "").toLowerCase() !== String(v).toLowerCase()) return false;
    else if (k !== "email" && row[k] !== v) return false;
  }
  return true;
}

test("source label is Academy trial sign-up", () => {
  assert.equal(SOURCE, "Academy trial sign-up");
});

test("grantOnTrialSignup writes true with source and date", async () => {
  const sb = memDb();
  const out = await grantOnTrialSignup(sb, { memberId: "mem_1", email: "Pat@Example.com" });
  assert.equal(out.granted, true);
  const row = sb.rows.get("mem_1");
  assert.equal(row.academy_soft_optin, true);
  assert.equal(row.email, "pat@example.com");
  assert.equal(row.source, SOURCE);
  assert.ok(row.opted_in_at);
});

test("unsubscribe sets false and a later trial grant does not re-add", async () => {
  const sb = memDb();
  await grantOnTrialSignup(sb, { memberId: "mem_1", email: "a@b.com" });
  const revoked = await revokePermanent(sb, { memberId: "mem_1", reason: "unsubscribe" });
  assert.equal(revoked.revoked, 1);
  assert.equal(sb.rows.get("mem_1").academy_soft_optin, false);
  const again = await grantOnTrialSignup(sb, { memberId: "mem_1", email: "a@b.com" });
  assert.equal(again.skipped, "opted_out");
  assert.equal(sb.rows.get("mem_1").academy_soft_optin, false);
});

test("send-time filter drops revoked members only", async () => {
  const sb = memDb([
    { member_id: "keep", academy_soft_optin: true },
    { member_id: "drop", academy_soft_optin: false },
  ]);
  const rows = await filterSendable(sb, [{ member_id: "keep" }, { member_id: "drop" }, { member_id: "unknown" }]);
  assert.deepEqual(rows.map((r) => r.member_id), ["keep", "unknown"]);
});
