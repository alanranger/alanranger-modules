/**
 * Exam banks: option IDs, shuffle, score, versioned paths.
 * Live JSON stays { options[], correct: index }. Runtime uses option ids.
 */

function optionId(index) {
  return String(index);
}

function storedBankVersion(details) {
  if (details && details.bankVersion != null && details.bankVersion !== "") {
    return Number(details.bankVersion);
  }
  return 1;
}

function currentBankVersion(moduleId) {
  return String(moduleId || "").indexOf("c2-") === 0 ? 2 : 1;
}

function bankPath(moduleId, version) {
  if (Number(version) === 1 && String(moduleId).indexOf("c2-") === 0) {
    return "modules/v1/" + moduleId + ".json";
  }
  return "modules/" + moduleId + ".json";
}

function bankUrl(moduleId, version, base) {
  const root = base || "https://alanranger.github.io/alanranger-modules/";
  return root + bankPath(moduleId, version);
}

function asOption(opt, i) {
  if (opt && typeof opt === "object") {
    return { id: String(opt.id != null ? opt.id : i), text: opt.text };
  }
  return { id: optionId(i), text: opt };
}

function normalizeBank(raw, moduleId) {
  const questions = (raw.questions || []).map(function (q, idx) {
    const options = (q.options || []).map(asOption);
    const correctId = q.correctId != null ? String(q.correctId) : optionId(q.correct);
    return {
      id: q.id || "q" + (idx + 1),
      text: q.question || q.text || "",
      options: options,
      correctId: correctId,
      reviewHint: q.reviewHint || ""
    };
  });
  return {
    moduleId: raw.moduleId || raw.id || moduleId,
    version: raw.version || 1,
    title: raw.title,
    passMark: raw.passMark || 80,
    questions: questions,
    feedbackMap: raw.feedbackMap || { topics: [], questionTopics: {}, topicLinks: {} }
  };
}

function shuffleArray(items, rng) {
  const rand = rng || Math.random;
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

function shuffleQuestionOptions(questions, rng) {
  return questions.map(function (q) {
    return Object.assign({}, q, { options: shuffleArray(q.options, rng) });
  });
}

function scoreAnswers(questions, answersByQid) {
  let correct = 0;
  const misses = [];
  questions.forEach(function (q) {
    if (String(answersByQid[q.id]) === String(q.correctId)) correct += 1;
    else misses.push({ id: q.id, reviewHint: q.reviewHint });
  });
  const total = questions.length;
  const percent = total ? Math.round((correct / total) * 100) : 0;
  return {
    correct: correct,
    total: total,
    percent: percent,
    pass: percent >= 80,
    misses: misses
  };
}

function optionOrderMap(questions) {
  const out = {};
  questions.forEach(function (q) {
    out[q.id] = q.options.map(function (o) { return o.id; });
  });
  return out;
}

function collectAnswers(questions, chosenFn) {
  const answers = {};
  questions.forEach(function (q) {
    answers[q.id] = chosenFn(q);
  });
  return answers;
}

function ordersDiffer(a, b) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return true;
  return keys.some(function (k) {
    return String(a[k]) !== String(b[k]);
  });
}

module.exports = {
  optionId,
  storedBankVersion,
  currentBankVersion,
  bankPath,
  bankUrl,
  normalizeBank,
  shuffleArray,
  shuffleQuestionOptions,
  scoreAnswers,
  optionOrderMap,
  collectAnswers,
  ordersDiffer
};
