import fs from "fs";
import path from "path";
import { createRequire } from "module";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const bank = require("../lib/exam-bank.js");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function readModule(rel) {
  return JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
}

function seededRng(seed) {
  let s = seed;
  return function () {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test("v2 c2 banks keep module ids, 10 questions, pass 80", () => {
  for (let n = 1; n <= 15; n++) {
    const id = fs.readdirSync(path.join(root, "modules")).find((f) =>
      f.startsWith("c2-" + String(n).padStart(2, "0"))
    );
    assert.ok(id, "missing c2-" + n);
    const live = readModule("modules/" + id);
    const v1 = readModule("modules/v1/" + id);
    assert.equal(live.moduleId, id.replace(/\.json$/, ""));
    assert.equal(live.version, 2);
    assert.equal(live.passMark, 80);
    assert.equal(live.questions.length, 10);
    assert.equal(v1.version, 1);
    assert.ok(v1.questions.length >= 8);
    if (id === "c2-01-composition-rules.json") {
      assert.notEqual(live.questions[0].question, v1.questions[0].question);
    }
  }
});

test("c2-01 v2 shuffled twice: order differs, marking by option id still 100%", () => {
  const raw = readModule("modules/c2-01-composition-rules.json");
  const norm = bank.normalizeBank(raw, "c2-01-composition-rules");
  const a = bank.shuffleQuestionOptions(norm.questions, seededRng(1));
  const b = bank.shuffleQuestionOptions(norm.questions, seededRng(99));
  assert.equal(bank.ordersDiffer(bank.optionOrderMap(a), bank.optionOrderMap(b)), true);
  const allCorrect = {};
  norm.questions.forEach((q) => { allCorrect[q.id] = q.correctId; });
  const scoreA = bank.scoreAnswers(a, allCorrect);
  const scoreB = bank.scoreAnswers(b, allCorrect);
  assert.equal(scoreA.percent, 100);
  assert.equal(scoreB.percent, 100);
  assert.equal(scoreA.misses.length, 0);
});

test("wrong option id is marked against the matching review hint", () => {
  const raw = readModule("modules/c2-01-composition-rules.json");
  const norm = bank.normalizeBank(raw, "c2-01-composition-rules");
  const answers = {};
  norm.questions.forEach((q) => {
    answers[q.id] = q.options.find((o) => o.id !== q.correctId).id;
  });
  const scored = bank.scoreAnswers(norm.questions, answers);
  assert.equal(scored.correct, 0);
  assert.equal(scored.misses[0].reviewHint, norm.questions[0].reviewHint);
});

test("existing attempt without bankVersion loads v1 questions", () => {
  const details = { misses: [] };
  assert.equal(bank.storedBankVersion(details), 1);
  assert.equal(bank.bankPath("c2-01-composition-rules", 1), "modules/v1/c2-01-composition-rules.json");
  const v1 = bank.normalizeBank(readModule("modules/v1/c2-01-composition-rules.json"));
  const v2 = bank.normalizeBank(readModule("modules/c2-01-composition-rules.json"));
  assert.match(v1.questions[0].text, /composition/i);
  assert.match(v2.questions[0].text, /where should composition start/i);
});

test("Foundation exam shuffles and still marks by option id", () => {
  const raw = readModule("modules/module-01-exposure.json");
  assert.equal(raw.version, 1);
  const norm = bank.normalizeBank(raw, "module-01-exposure");
  const shuffled = bank.shuffleQuestionOptions(norm.questions, seededRng(7));
  const answers = {};
  shuffled.forEach((q) => { answers[q.id] = q.correctId; });
  const scored = bank.scoreAnswers(shuffled, answers);
  assert.equal(scored.percent, 100);
  assert.equal(bank.currentBankVersion("module-01-exposure"), 1);
  assert.equal(bank.currentBankVersion("c2-01-composition-rules"), 2);
});
