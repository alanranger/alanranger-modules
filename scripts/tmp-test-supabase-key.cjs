const fs = require("fs");
const { createClient } = require("@supabase/supabase-js");

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    process.env[m[1]] = v.replace(/\\n/g, "\n");
  }
}

// Email secrets from Vercel; Supabase from local (Vercel pull key is invalid here).
loadEnv(".env.vercel.tmp");
loadEnv(".env.local");

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const sb = createClient(url, key, { auth: { persistSession: false } });

sb.from("academy_email_events")
  .select("id", { count: "exact", head: true })
  .then(({ count, error }) => {
    console.log(error ? "fail " + error.message : "ok count=" + count);
  });
