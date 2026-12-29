/**
 * Stage-aware progress sentences for lifecycle emails (zero modules = honest copy).
 */

function zeroModuleLine(nextModuleLabel) {
  const label = nextModuleLabel || "your first module";
  return `You hadn't opened a module yet — your first step is ready: **${label}**`;
}

function modulesBold(n) {
  const count = Number(n) || 0;
  return count === 1 ? "**1 module**" : `**${count} modules**`;
}

/**
 * @param {string} stageKey
 * @param {{ modulesOpened?: number, badgeGapPhrase?: string, nextBadge?: string, nextModuleLabel?: string }} v
 */
function lifecycleProgressBlock(stageKey, v) {
  const opened = Number(v?.modulesOpened) || 0;
  const gap = v?.badgeGapPhrase || "a single step";
  const badge = v?.nextBadge || "Foundation";

  if (opened === 0) {
    if (stageKey === "day-plus-7") {
      return `${zeroModuleLine(v?.nextModuleLabel)} — nothing lost; it's still waiting on your account`;
    }
    return zeroModuleLine(v?.nextModuleLabel);
  }

  const countBold = modulesBold(opened);
  const plain = opened === 1 ? "1 module" : `${opened} modules`;

  switch (stageKey) {
    case "day-minus-7":
      return `Here's where you've got to so far: you've opened ${countBold}, which puts you **${gap}** from earning your **${badge}** badge`;
    case "day-minus-1":
      return `Here's what you've got so far: you've opened ${countBold} and you're **${gap}** from your **${badge}** badge`;
    case "day-plus-7":
      return `You'd got to ${plain}, **${gap}** from your **${badge}** badge — so you were well underway`;
    case "day-plus-20":
      return `But here's where you'd got to: you opened ${countBold}, which had you **${gap}** from your **${badge}** badge`;
    case "day-plus-30":
      return `You'd opened ${countBold} and were **${gap}** from your **${badge}** badge`;
    case "day-plus-60":
      return `Your account and everything you built are still here — ${countBold} opened, **${gap}** from your **${badge}** badge`;
    case "day-plus-90":
      return `Your account is still here, with ${countBold} you opened and your progress towards your **${badge}** badge still saved`;
    default:
      return `You've opened ${countBold}, **${gap}** from your **${badge}** badge`;
  }
}

module.exports = {
  zeroModuleLine,
  lifecycleProgressBlock,
};