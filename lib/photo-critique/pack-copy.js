function critiqueWord(n) {
  return Number(n) === 1 ? 'critique' : 'critiques';
}

function monthlyCount(allowance) {
  if (!allowance || allowance.unlimited) return null;
  const n = Number(allowance.allowance);
  if (!Number.isFinite(n) || n < 1) return null;
  return n;
}

function usedMonthCopy(allowance, monthName) {
  const n = monthlyCount(allowance);
  const month = monthName || 'this month';
  if (n == null) return `You've used your free critiques for ${month}.`;
  return `You've used your ${n} ${critiqueWord(n)} for ${month}.`;
}

function usedOutCopy(allowance, monthName, isDemo) {
  if (isDemo) return "You've used your demo photos.";
  return usedMonthCopy(allowance, monthName);
}

function packFirstCopy(_allowance) {
  return 'If you\'re an Academy member, your free monthly critiques are always used first, then your pack critiques.';
}

module.exports = {
  critiqueWord,
  monthlyCount,
  usedMonthCopy,
  usedOutCopy,
  packFirstCopy
};
