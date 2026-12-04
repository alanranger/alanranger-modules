/** Academy foundation lessons linked from critique steps (criteria-v1.9 §6). */

const LESSONS = {
  26: {
    id: 26,
    short: 'Composition Rules',
    title: 'Mastering Photography Composition Rules',
    url: 'https://www.alanranger.com/blog-on-photography/mastering-photography-composition-rules'
  },
  27: {
    id: 27,
    short: 'Framing',
    title: 'What Is Framing in Photography',
    url: 'https://www.alanranger.com/blog-on-photography/what-is-framing-in-photography'
  },
  28: {
    id: 28,
    short: 'Storytelling',
    title: 'The Art of Storytelling Photography',
    url: 'https://www.alanranger.com/blog-on-photography/the-art-of-storytelling-photography'
  },
  29: {
    id: 29,
    short: 'Leading Lines',
    title: 'What Are Leading Lines in Photography',
    url: 'https://www.alanranger.com/blog-on-photography/what-are-leading-lines-in-photography'
  },
  30: {
    id: 30,
    short: 'Negative Space',
    title: 'What Is Negative Space in Photography',
    url: 'https://www.alanranger.com/blog-on-photography/what-is-negative-space-in-photography'
  },
  31: {
    id: 31,
    short: 'Contrast',
    title: 'What Is Contrast in Photography',
    url: 'https://www.alanranger.com/blog-on-photography/what-is-contrast-in-photography'
  },
  32: {
    id: 32,
    short: 'Balance',
    title: 'Finding Your Compositional Balance',
    url: 'https://www.alanranger.com/blog-on-photography/finding-your-compositional-balance'
  },
  33: {
    id: 33,
    short: 'Observation',
    title: 'Photography Is an Art of Observation',
    url: 'https://www.alanranger.com/blog-on-photography/photography-is-an-art-of-observation'
  },
  34: {
    id: 34,
    short: 'Improve Composition',
    title: 'How to Improve Your Photography Composition',
    url: 'https://www.alanranger.com/blog-on-photography/how-to-improve-your-photography-composition'
  },
  35: {
    id: 35,
    short: 'Photography Style',
    title: 'How to Find Your Photography Style',
    url: 'https://www.alanranger.com/blog-on-photography/how-to-find-your-photography-style'
  },
  simplification: {
    id: 'simplification',
    short: 'Simplification',
    title: 'Simplifying Your Photography Composition',
    url: 'https://www.alanranger.com/blog-on-photography/simplifying-your-photography-composition'
  }
};

function lessonOf(id) {
  if (id == null || id === '') return null;
  const key = Number.isFinite(Number(id)) && String(id) !== 'simplification'
    ? Number(id)
    : id;
  return LESSONS[key] || null;
}

function lessonChipLabel(lesson) {
  if (!lesson) return null;
  if (lesson.id === 'simplification') return `Lesson · ${lesson.short}`;
  const n = String(lesson.id).padStart(2, '0');
  return `Lesson ${n}, ${lesson.short}`;
}

module.exports = { LESSONS, lessonOf, lessonChipLabel };
