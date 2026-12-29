/**
 * Shared merge-field enrichment for email templates (server + admin preview).
 */

const { DASHBOARD_URL, MODULE_MAP_URL } = require("./lifecycleEmailConfig");
const { composeNextModuleLabel } = require("./foundation-module-meta");
const { lifecycleProgressBlock } = require("./lifecycle-progress-copy");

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

function joinGapParts(parts) {
  if (!parts.length) return "a single step";
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function badgeGapPhrase(modules, exams, modulesOpened, activeDays) {
  const parts = [];
  const m = Number(modules);
  const e = Number(exams);
  const d = Number(activeDays);
  if (Number.isFinite(m) && m > 0) parts.push(moduleCountPhrase(m));
  if (Number.isFinite(e) && e > 0) parts.push(examCountPhrase(e));
  const days = activeDayPhrase(d);
  if (days) parts.push(days);
  if (parts.length) return joinGapParts(parts);
  return "a single step";
}

function safeFirstName(value) {
  const name = String(value || "").trim();
  if (!name || name === "there") return "there";
  return name.split(/\s+/)[0];
}

function enrichRenderVars(vars) {
  const base = vars && typeof vars === "object" ? { ...vars } : {};
  base.firstName = safeFirstName(base.firstName);
  const opened = base.modulesOpened;
  const toNext = base.modulesToNextBadge;
  base.modulesOpenedPhrase = moduleCountPhrase(opened);
  if (base.badgeGapPhrase == null || base.badgeGapPhrase === "") {
    base.badgeGapPhrase = badgeGapPhrase(
      base.modulesToNextBadge,
      base.examsToNextBadge,
      base.modulesOpened,
      base.activeDaysToNextBadge
    );
  }
  base.modulesToNextBadgePhrase =
    typeof toNext === "string" && toNext.includes("module")
      ? toNext
      : base.badgeGapPhrase;
  base.dashboardUrl = base.dashboardUrl || base.upgradeUrl || DASHBOARD_URL;
  base.moduleMapUrl = base.moduleMapUrl || MODULE_MAP_URL;
  if (!base.nextModuleLabel) {
    base.nextModuleLabel = composeNextModuleLabel(
      base.nextModuleRef,
      base.nextModuleTitle,
      base.nextModuleSection
    );
  }
  if (base.stageKey) {
    base.lifecycleProgressBlock = lifecycleProgressBlock(base.stageKey, base);
  }
  return base;
}

module.exports = {
  moduleCountPhrase,
  examCountPhrase,
  badgeGapPhrase,
  safeFirstName,
  enrichRenderVars,
};
