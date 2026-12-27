import styles from '../../styles/PhotoCritique.module.css';

const PILL = {
  done: '✓ Done',
  current: 'Do this now',
  next: 'Next',
  later: 'Then'
};

export default function StepCard({
  n,
  title,
  mode,
  summary,
  teaser,
  onChange,
  changeLabel,
  currentRef,
  children
}) {
  return (
    <div
      ref={mode === 'current' ? currentRef : undefined}
      className={styles.stepWrap}
      data-step={String(n)}
      data-step-mode={mode}
    >
      {mode === 'current' ? <p className={styles.youAreHere}>▼ YOU ARE HERE</p> : null}
      <section
        className={`${styles.stepCard} ${styles[`stepMode_${mode}`]}${mode === 'current' ? ` ${styles.activePulse}` : ''}`}
        aria-current={mode === 'current' ? 'step' : undefined}
        aria-disabled={mode === 'next' || mode === 'later' ? 'true' : undefined}
      >
        <div className={styles.stepCardHead}>
          <h3 className={styles.stepLabel} data-step-heading="1">
            <span className={styles.stepNum}>Step {n}:</span> {title}
          </h3>
          <span className={`${styles.stepPill} ${styles[`pill_${mode}`]}`}>{PILL[mode]}</span>
        </div>
        {mode === 'done' ? (
          <p className={styles.stepSummary}>
            <span>{summary}</span>
            {onChange ? (
              <button type="button" className={styles.changeLink} onClick={onChange}>
                {changeLabel || 'Change'}
              </button>
            ) : null}
          </p>
        ) : null}
        {mode === 'current' ? children : null}
        {(mode === 'next' || mode === 'later') && teaser ? (
          <p className={styles.stepHelp}>{teaser}</p>
        ) : null}
      </section>
    </div>
  );
}

export function stepMode(n, current, done) {
  if (n === current) return 'current';
  if (done[n]) return 'done';
  if (n === current + 1) return 'next';
  return 'later';
}
