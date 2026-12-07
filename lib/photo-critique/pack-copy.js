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

function packFirstCopy(allowance) {
  const n = monthlyCount(allowance);
  if (n == null) return 'Your free monthly critiques are always used first; pack critiques after.';
  return `Your ${n} free monthly ${critiqueWord(n)} are always used first; pack critiques after.`;
}

module.exports = {
  critiqueWord,
  monthlyCount,
  usedMonthCopy,
  packFirstCopy
};
