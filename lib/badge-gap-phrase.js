/**
 * Short badge-gap wording for email merge fields (matches paid-lifecycle checklist math).
 */

const { GRADUATE_TARGETS, MASTER_TARGETS } = require("./academy-badge-gates");

function moduleCountPhrase(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "0 modules";
  return n === 1 ? "1 module" : `${n} modules`;
}

function examCountPhrase(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "0 exams";
  return n === 1 ? "1 exam" : `${n} exams`;
}

function activeDayPhrase(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n === 1 ? "1 more active day" : `${n} more active days`;
}

function foundationGapParts(g, engagementDegraded) {
  if (!g) return [];
  const parts = [];
  if (!g.module01Opened) {
    parts.push("Module 01 still to open");
  }
  const modNeed = Math.max(0, (g.modulesTarget || 0) - (g.modulesOpened || 0));
  if (modNeed > 0) parts.push(moduleCountPhrase(modNeed));
  if (!g.activeDaysDegraded && !engagementDegraded) {
    const dayNeed = Math.max(0, (g.activeDaysTarget || 0) - (g.activeDaysFirst14 || 0));
    const dayPhrase = activeDayPhrase(dayNeed);
    if (dayPhrase) parts.push(dayPhrase);
  }
  return parts;
}

function practitionerGapParts(g) {
  if (!g) return [];
  const parts = [];
  const camNeed = Math.max(0, (g.cameraTarget || 0) - (g.cameraOpened || 0));
  const compNeed = Math.max(0, (g.compositionTarget || 0) - (g.compositionOpened || 0));
  const pdfNeed = Math.max(0, (g.pdfAssignmentsTarget || 0) - (g.pdfAssignmentsOpened || 0));
  const examNeed = Math.max(0, (g.examsPassedTarget || 0) - (g.examsPassed || 0));
  const compExamNeed = Math.max(0, (g.compositionExamsPassedTarget || 0) - (g.compositionExamsPassed || 0));
  if (camNeed > 0) parts.push(camNeed === 1 ? "1 camera module" : `${camNeed} camera modules`);
  if (compNeed > 0) {
    parts.push(compNeed === 1 ? "1 composition module" : `${compNeed} composition modules`);
  }
  if (pdfNeed > 0) {
    parts.push(pdfNeed === 1 ? "1 practice assignment" : `${pdfNeed} practice assignments`);
  }
  if (examNeed > 0) {
    parts.push(examNeed === 1 ? "1 foundation exam" : `${examNeed} foundation exams`);
  }
  if (compExamNeed > 0) {
    parts.push(compExamNeed === 1 ? "1 composition exam" : `${compExamNeed} composition exams`);
  }
  return parts;
}

function certifiedGapParts(g) {
  if (!g) return [];
  const parts = [];
  if (g.requiresConversion) parts.push("paid membership conversion");
  const fExamNeed = Math.max(0, (g.examsPassedTarget || 0) - (g.examsPassed || 0));
  const cExamNeed = Math.max(0, (g.compositionExamsPassedTarget || 0) - (g.compositionExamsPassed || 0));
  const camNeed = Math.max(0, (g.cameraTarget || 0) - (g.cameraOpened || 0));
  const compNeed = Math.max(0, (g.compositionTarget || 0) - (g.compositionOpened || 0));
  const poolNeed = Math.max(0, (g.assignmentsAndPacksPoolTarget || 0) - (g.assignmentsAndPacksPool || 0));
  if (fExamNeed > 0) {
    parts.push(fExamNeed === 1 ? "1 foundation exam" : `${fExamNeed} foundation exams`);
  }
  if (cExamNeed > 0) {
    parts.push(cExamNeed === 1 ? "1 composition exam" : `${cExamNeed} composition exams`);
  }
  if (camNeed > 0) parts.push(camNeed === 1 ? "1 camera module" : `${camNeed} camera modules`);
  if (compNeed > 0) {
    parts.push(compNeed === 1 ? "1 composition module" : `${compNeed} composition modules`);
  }
  if (poolNeed > 0) {
    parts.push(
      poolNeed === 1 ? "1 assignment or practice pack" : `${poolNeed} assignments or practice packs`
    );
  }
  if (g.appliedLearningOpened != null) {
    const alNeed = Math.max(0, (g.appliedLearningTarget || 0) - g.appliedLearningOpened);
    if (alNeed > 0) {
      parts.push(alNeed === 1 ? "1 applied learning module" : `${alNeed} applied learning modules`);
    }
  }
  return parts;
}

function longevityGapParts(g, targets) {
  if (!g) return [];
  const rows = [
    { cur: g.appliedLearningOpened, tgt: targets.appliedLearning, label: "applied learning module" },
    { cur: g.practicePacksOpened, tgt: targets.practicePacks, label: "practice pack" },
    { cur: g.pdfAssignmentsOpened, tgt: targets.pdfAssignments, label: "PDF assignment" },
    { cur: g.distinctActiveMonthsAllTime, tgt: targets.activeMonths, label: "active month" },
  ];
  const parts = [];
  rows.forEach((row) => {
    if (row.cur == null) return;
    const need = Math.max(0, row.tgt - row.cur);
    if (need <= 0) return;
    parts.push(need === 1 ? `1 ${row.label}` : `${need} ${row.label}s`);
  });
  return parts;
}

function joinGapParts(parts) {
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function zeroGapFallback(modulesOpened) {
  const opened = Number(modulesOpened);
  if (Number.isFinite(opened) && opened === 0) return "still near the start";
  return "a single step";
}

/**
 * @param {{ nextBadgeKey: string, breakdown: object, modulesOpened?: number, engagementDegraded?: boolean }} input
 */
function computeBadgeGapPhrase(input) {
  const nextBadgeKey = input?.nextBadgeKey;
  const breakdown = input?.breakdown;
  const modulesOpened = input?.modulesOpened;
  const engagementDegraded = input?.engagementDegraded === true;
  if (!nextBadgeKey || !breakdown) return zeroGapFallback(modulesOpened);

  let parts = [];
  if (nextBadgeKey === "foundation") {
    parts = foundationGapParts(breakdown.foundation, engagementDegraded);
  } else if (nextBadgeKey === "practitioner") {
    parts = practitionerGapParts(breakdown.practitioner);
  } else if (nextBadgeKey === "certified") {
    parts = certifiedGapParts(breakdown.certified);
  } else if (nextBadgeKey === "graduate") {
    parts = longevityGapParts(breakdown.graduate, GRADUATE_TARGETS);
  } else if (nextBadgeKey === "master") {
    parts = longevityGapParts(breakdown.master, MASTER_TARGETS);
  }

  if (!parts.length) return zeroGapFallback(modulesOpened);
  return joinGapParts(parts);
}

module.exports = {
  computeBadgeGapPhrase,
  foundationGapParts,
  joinGapParts,
  zeroGapFallback,
};