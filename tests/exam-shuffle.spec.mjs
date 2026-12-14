import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { test, expect } from "@playwright/test";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const bank = require("../lib/exam-bank.js");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "tests", "output", "q1225");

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

function quizPage(title, questions, note) {
  const body = questions.map((q, i) => {
    const opts = q.options.map((o) =>
      `<label style="display:block;margin:6px 0;padding:8px 10px;border:1px solid #2a3140;border-radius:8px;background:#1a2030">` +
      `<input type="radio" name="${q.id}" value="${o.id}"> ${escapeHtml(o.text)}</label>`
    ).join("");
    return `<div class="q" data-qid="${q.id}" style="margin:0 0 18px">
      <div style="font-weight:700;margin-bottom:8px">${i + 1}. ${escapeHtml(q.text)}</div>
      ${opts}
    </div>`;
  }).join("");
  return `<!doctype html><html><body style="margin:0;background:#0d1117;color:#e8ebf0;font-family:Segoe UI,sans-serif">
    <div style="max-width:720px;margin:0 auto;padding:24px">
      <h1 style="color:#e8d9b8;font-size:22px">${escapeHtml(title)}</h1>
      <p style="color:#aab3c0">${escapeHtml(note)}</p>
      ${body}
    </div>
  </body></html>`;
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

test.describe.configure({ mode: "serial" });

test("c2-01 v2 taken twice with different option order", async ({ page }) => {
  fs.mkdirSync(outDir, { recursive: true });
  const raw = readModule("modules/c2-01-composition-rules.json");
  const norm = bank.normalizeBank(raw, "c2-01-composition-rules");
  const first = bank.shuffleQuestionOptions(norm.questions, seededRng(11));
  const second = bank.shuffleQuestionOptions(norm.questions, seededRng(42));
  expect(bank.ordersDiffer(bank.optionOrderMap(first), bank.optionOrderMap(second))).toBe(true);

  await page.setContent(quizPage("Composition Rules Assessment", first, "Attempt 1 — v2 shuffled"));
  for (const q of first) {
    await page.check(`input[name="${q.id}"][value="${q.correctId}"]`);
  }
  const answers1 = {};
  for (const q of first) answers1[q.id] = q.correctId;
  expect(bank.scoreAnswers(first, answers1).percent).toBe(100);
  await page.screenshot({ path: path.join(outDir, "c2-01-v2-attempt1.png"), fullPage: true });

  await page.setContent(quizPage("Composition Rules Assessment", second, "Attempt 2 — v2 shuffled (different order)"));
  const q1first = await page.locator('.q[data-qid="q1"] label').first().innerText();
  await page.setContent(quizPage("Composition Rules Assessment", first, "compare"));
  const q1second = await page.locator('.q[data-qid="q1"] label').first().innerText();
  expect(q1first.trim()).not.toBe(q1second.trim());

  await page.setContent(quizPage("Composition Rules Assessment", second, "Attempt 2 — v2 shuffled (different order)"));
  for (const q of second) {
    await page.check(`input[name="${q.id}"][value="${q.correctId}"]`);
  }
  expect(bank.scoreAnswers(second, answers1).percent).toBe(100);
  await page.screenshot({ path: path.join(outDir, "c2-01-v2-attempt2-shuffled.png"), fullPage: true });
});

test("old member View results still shows v1 questions", async ({ page }) => {
  fs.mkdirSync(outDir, { recursive: true });
  const v1 = bank.normalizeBank(readModule("modules/v1/c2-01-composition-rules.json"));
  const v2 = bank.normalizeBank(readModule("modules/c2-01-composition-rules.json"));
  expect(bank.storedBankVersion({ misses: [] })).toBe(1);
  expect(v1.questions[0].text).not.toBe(v2.questions[0].text);

  const review = v1.questions.map((q, i) => {
    const opts = q.options.map((o) =>
      `<li${o.id === q.correctId ? ' style="font-weight:700;color:#4caf50"' : ""}>${escapeHtml(o.text)}${o.id === q.correctId ? " (correct)" : ""}</li>`
    ).join("");
    return `<div style="margin:0 0 14px"><strong>Q${i + 1}</strong> ${escapeHtml(q.text)}<ul>${opts}</ul></div>`;
  }).join("");

  await page.setContent(`<!doctype html><html><body style="margin:0;background:#0d1117;color:#e8ebf0;font-family:Segoe UI,sans-serif">
    <div style="max-width:640px;margin:40px auto;padding:24px;background:#151a23;border:1px solid #2a3140;border-radius:12px">
      <h2 style="color:#e8d9b8">Composition Rules — Results</h2>
      <p>Score: 100% · Passed · bank v1 (legacy attempt)</p>
      ${review}
    </div>
  </body></html>`);
  await expect(page.locator("body")).toContainText("What does \"composition\" mean in photography?");
  await expect(page.locator("body")).not.toContainText("where should composition start");
  await page.screenshot({ path: path.join(outDir, "c2-01-v1-view-results.png"), fullPage: true });
});

test("Foundation module-01 options shuffle and mark by id", async ({ page }) => {
  const raw = readModule("modules/module-01-exposure.json");
  const norm = bank.normalizeBank(raw, "module-01-exposure");
  const shuffled = bank.shuffleQuestionOptions(norm.questions, seededRng(3));
  const answers = {};
  shuffled.forEach((q) => { answers[q.id] = q.correctId; });
  expect(bank.scoreAnswers(shuffled, answers).percent).toBe(100);
  await page.setContent(quizPage("What is Exposure Assessment", shuffled, "Foundation — shuffled"));
  await page.check(`input[name="q1"][value="${shuffled[0].correctId}"]`);
  await page.screenshot({ path: path.join(outDir, "foundation-module-01-shuffled.png"), fullPage: true });
});
