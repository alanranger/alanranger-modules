/** Fixed framework labels for the v7 result page — never from the model. */

export const FOUR_QUESTIONS = [
  { label: 'What matters to you?', stepHint: '→ Step 1', href: '#step1' },
  { label: "What's actually in the frame?", stepHint: '→ Steps 2 and 4', href: '#step2' },
  { label: 'What could you leave out?', stepHint: '→ Step 5', href: '#step5' },
  { label: 'Does it do what you intended?', stepHint: '→ Step 4', href: '#step4' }
];

export const JUDGEMENT_AREAS = [
  { name: 'Purpose & feeling', prompt: 'Does it carry a feeling?', href: '#step3' },
  { name: 'Attention & structure', prompt: 'Is the eye guided to what matters?', href: '#step4' },
  { name: 'Relationships', prompt: 'Do the elements work together?', href: '#step2' },
  { name: 'Review & refinement', prompt: 'Does the edit help or hinder?', href: '#step5' }
];

export const GLANCE_META = {
  see: { title: 'SEE', arrow: true, sub: 'What you noticed', steps: 'steps 1–2', stageSub: 'What you saw', href: '#see' },
  feel: { title: 'FEEL', arrow: true, sub: 'Does the feeling reach the viewer?', steps: 'steps 3–4', stageSub: 'Does the feeling reach the viewer?', href: '#feel' },
  technique: { title: 'TECHNIQUE', arrow: false, sub: 'Does the craft serve it?', steps: 'step 5', stageSub: 'Does the craft serve it?', href: '#technique' }
};

export function shortText(s, max = 140) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 60 ? cut.slice(0, sp) : cut).trim()}…`;
}

export function glanceVerdict(key, st) {
  const ok = st?.status === 'ok' || st?.status === 'clear';
  if (key === 'technique') {
    return ok
      ? { icon: '✓', label: 'Clear', color: '#10b981' }
      : { icon: '!', label: 'Borderline', color: '#fbbf24' };
  }
  return ok
    ? { icon: '✓', label: 'Clear', color: '#10b981' }
    : { icon: '!', label: 'Partly', color: '#fbbf24' };
}

export function judgementVerdict(raw) {
  const s = String(raw?.status || '').toLowerCase();
  if (s.includes('strength') || s === 'ok') return { icon: '✓', label: 'Strength', color: '#10b981', main: false };
  if (s.includes('fine')) return { icon: '✓', label: 'Fine', color: '#10b981', main: false };
  if (s.includes('main') || s.includes('attention') || s.includes('needs')) {
    return { icon: '!', label: 'Main issue', color: '#fbbf24', main: true };
  }
  return { icon: '!', label: 'Room to improve', color: '#fbbf24', main: false };
}

export function lessonLabel(link) {
  if (!link?.title && !link?.url) return null;
  const t = String(link.title || 'Lesson').trim();
  return t.startsWith('Lesson') ? t : `Lesson · ${t}`;
}
