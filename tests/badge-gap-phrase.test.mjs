import test from "node:test";
import assert from "node:assert/strict";
import { computeBadgeGapPhrase, zeroGapFallback } from "../lib/badge-gap-phrase.js";
import { badgeGapPhrase, enrichRenderVars } from "../lib/emailMergeVars.js";
import { DEFAULTS, renderTemplate } from "../lib/emailTemplateDefaults.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { remainingGapFromGate } = require("../lib/admin-gate-stats.js");

test("computeBadgeGapPhrase — foundation active days only", () => {
  const phrase = computeBadgeGapPhrase({
    nextBadgeKey: "foundation",
    breakdown: {
      foundation: {
        module01Opened: true,
        modulesOpened: 3,
        modulesTarget: 3,
        activeDaysFirst14: 2,
        activeDaysTarget: 3,
        activeDaysDegraded: false,
      },
    },
    modulesOpened: 3,
  });
  assert.equal(phrase, "1 more active day");
});

test("computeBadgeGapPhrase — modules and active days", () => {
  const phrase = computeBadgeGapPhrase({
    nextBadgeKey: "foundation",
    breakdown: {
      foundation: {
        module01Opened: true,
        modulesOpened: 1,
        modulesTarget: 3,
        activeDaysFirst14: 1,
        activeDaysTarget: 3,
        activeDaysDegraded: false,
      },
    },
    modulesOpened: 1,
  });
  assert.equal(phrase, "2 modules and 2 more active days");
});

test("computeBadgeGapPhrase — practitioner exams only", () => {
  const phrase = computeBadgeGapPhrase({
    nextBadgeKey: "practitioner",
    breakdown: {
      practitioner: {
        cameraOpened: 10,
        cameraTarget: 10,
        compositionOpened: 5,
        compositionTarget: 5,
        pdfAssignmentsOpened: 3,
        pdfAssignmentsTarget: 3,
        examsPassed: 4,
        examsPassedTarget: 6,
        compositionExamsPassed: 4,
        compositionExamsPassedTarget: 4,
      },
    },
    modulesOpened: 20,
  });
  assert.equal(phrase, "2 foundation exams");
});

test("legacy badgeGapPhrase modules and exams", () => {
  assert.equal(badgeGapPhrase(2, 1, 5), "2 modules and 1 exam");
  assert.equal(badgeGapPhrase(2, 0, 5), "2 modules");
  assert.equal(badgeGapPhrase(0, 1, 5), "1 exam");
  assert.equal(badgeGapPhrase(0, 0, 5, 1), "1 more active day");
  assert.equal(badgeGapPhrase(2, 0, 1, 1), "2 modules and 1 more active day");
  assert.equal(badgeGapPhrase(0, 0, 8), "a single step");
});

test("zero gap fallback reads in template context", () => {
  const gap = zeroGapFallback(8);
  assert.match(gap, /single step/);
});

const TEMPLATE_SNIPPETS = Object.entries(DEFAULTS).filter(
  ([, t]) => t.body_md && (t.body_md.includes("{{badgeGapPhrase}}") || t.body_md.includes("{{modulesToNextBadgePhrase}}"))
);

test("render templates with gap cases", () => {
  const cases = [
    { label: "modules only", vars: { modulesOpened: 5, modulesToNextBadge: 2, examsToNextBadge: 0, badgeGapPhrase: "2 modules", nextBadge: "Foundation", currentBadge: "Enrolled", firstName: "Alex" } },
    { label: "exams only", vars: { modulesOpened: 12, modulesToNextBadge: 0, examsToNextBadge: 2, badgeGapPhrase: "2 foundation exams", nextBadge: "Practitioner", currentBadge: "Foundation", firstName: "Alex" } },
    { label: "active days only", vars: { modulesOpened: 3, modulesToNextBadge: 0, examsToNextBadge: 0, badgeGapPhrase: "1 more active day", nextBadge: "Foundation", currentBadge: "Enrolled", firstName: "Alex" } },
    { label: "modules + active days", vars: { modulesOpened: 1, modulesToNextBadge: 2, examsToNextBadge: 0, badgeGapPhrase: "2 modules and 2 more active days", nextBadge: "Foundation", currentBadge: "Enrolled", firstName: "Alex" } },
    { label: "modules + exams", vars: { modulesOpened: 8, modulesToNextBadge: 2, examsToNextBadge: 1, badgeGapPhrase: "2 modules and 1 exam", nextBadge: "Practitioner", currentBadge: "Foundation", firstName: "Alex" } },
    { label: "zero gap", vars: { modulesOpened: 8, modulesToNextBadge: 0, examsToNextBadge: 0, badgeGapPhrase: "a single step", nextBadge: "Foundation", currentBadge: "Enrolled", firstName: "Alex" } },
    { label: "unknown start", vars: { modulesOpened: 0, modulesToNextBadge: 0, examsToNextBadge: 0, badgeGapPhrase: "a single step", nextBadge: "Foundation", currentBadge: "Enrolled", firstName: "Alex" } },
  ];
  for (const [stageKey, t] of TEMPLATE_SNIPPETS) {
    for (const c of cases) {
      const merged = enrichRenderVars(c.vars);
      const rendered = renderTemplate(t.body_md, merged);
      assert.ok(!rendered.includes("almost at your next badge"), `${stageKey} / ${c.label}`);
      assert.ok(!rendered.includes("{{badgeGapPhrase}}"), `${stageKey} / ${c.label} unresolved merge`);
    }
  }
});

test("remainingGapFromGate counts foundation active days", () => {
  const gap = remainingGapFromGate("foundation", {
    modulesOpened: 3,
    modulesTarget: 3,
    activeDaysFirst14: 2,
    activeDaysTarget: 3,
    activeDaysDegraded: false,
  });
  assert.equal(gap.modules, 0);
  assert.equal(gap.exams, 0);
  assert.equal(gap.activeDays, 1);
});