/**
 * Archive live c2 JSON as v1, install Drive v2 banks as current modules/*.json,
 * stamp version:1 on Foundation banks.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const modulesDir = path.join(root, "modules");
const v1Dir = path.join(modulesDir, "v1");
const v2Dir = "C:/Users/alan/Google Drive/Claude shared resources/Academy/CERT2-exam-content/v2-json-2026-12-14";

const C2 = [
  "c2-01-composition-rules",
  "c2-02-framing",
  "c2-03-leading-lines",
  "c2-04-negative-space",
  "c2-05-contrast",
  "c2-06-balance",
  "c2-07-macro",
  "c2-08-landscape",
  "c2-09-product",
  "c2-10-minimalist",
  "c2-11-still-life",
  "c2-12-long-exposure",
  "c2-13-architecture",
  "c2-14-portrait",
  "c2-15-black-white"
];

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

fs.mkdirSync(v1Dir, { recursive: true });

for (const id of C2) {
  const livePath = path.join(modulesDir, id + ".json");
  const live = JSON.parse(fs.readFileSync(livePath, "utf8"));
  live.version = 1;
  writeJson(path.join(v1Dir, id + ".json"), live);

  const v2Path = path.join(v2Dir, id + ".v2.json");
  const src = JSON.parse(fs.readFileSync(v2Path, "utf8"));
  if (!Array.isArray(src.questions) || src.questions.length !== 10) {
    throw new Error(id + " v2 must have 10 questions, got " + (src.questions || []).length);
  }
  src.questions.forEach(function (q, i) {
    if (!q.options || q.options.length !== 4) throw new Error(id + " q" + (i + 1) + " needs 4 options");
    if (typeof q.correct !== "number" || q.correct < 0 || q.correct > 3) {
      throw new Error(id + " q" + (i + 1) + " bad correct index");
    }
  });
  writeJson(livePath, {
    moduleId: src.id || id,
    version: 2,
    title: src.title,
    passMark: src.passMark || 80,
    links: src.links || live.links,
    questions: src.questions
  });
}

for (const name of fs.readdirSync(modulesDir)) {
  if (!name.startsWith("module-") || !name.endsWith(".json")) continue;
  const file = path.join(modulesDir, name);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.version == null) data.version = 1;
  writeJson(file, data);
}

console.log("installed 15 v2 banks, archived v1, stamped foundation version 1");
