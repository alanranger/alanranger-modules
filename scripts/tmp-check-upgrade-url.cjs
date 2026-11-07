const fs = require("fs");
function load(file, overwrite) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (overwrite || !(m[1] in process.env)) process.env[m[1]] = v;
  }
}
load(".env.vercel.tmp", false);
load(".env.local", true);
console.log(
  "REENGAGE_LINK_SECRET",
  process.env.REENGAGE_LINK_SECRET ? "set len=" + process.env.REENGAGE_LINK_SECRET.length : "MISSING"
);
console.log(
  "ORPHANED_WEBHOOK_SECRET",
  process.env.ORPHANED_WEBHOOK_SECRET ? "set len=" + process.env.ORPHANED_WEBHOOK_SECRET.length : "MISSING"
);
const { buildPersonalUpgradeUrl, DASHBOARD_URL } = require("../lib/reengage-link");
const u = buildPersonalUpgradeUrl("mem_test", "test@example.com", null, "REWIND20");
console.log("upgradeUrl", u);
console.log("isDashboardFallback", u === DASHBOARD_URL || String(u).includes("/academy/dashboard"));

// simulate catch-up env order bug: local overwrite clearing secrets?
const secretsInLocal = [];
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  if (/^(REENGAGE_LINK_SECRET|ORPHANED_WEBHOOK_SECRET)=/.test(line)) secretsInLocal.push(line.split("=")[0]);
}
console.log("local has secrets keys:", secretsInLocal.join(",") || "(none)");
