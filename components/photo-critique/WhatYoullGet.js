import styles from '../../styles/PhotoCritique.module.css';
import { STATUS, STAGE_COLOURS } from '../../lib/photo-critique/result-framework';

const AREAS = [
  { name: 'Purpose & feeling', state: 'Strength', ok: true },
  { name: 'Attention & structure', state: 'Fine', ok: true },
  { name: 'Relationships', state: 'Strength', ok: true },
  { name: 'Review & refinement', state: 'Room to improve', ok: false }
];

const GLANCE = [
  { key: 'see', title: 'SEE', state: 'Clear', ok: true },
  { key: 'feel', title: 'FEEL', state: 'Clear', ok: true },
  { key: 'technique', title: 'TECHNIQUE', state: 'Borderline', ok: false }
];

function Ic({ ok }) {
  return (
    <span
      className={styles.getIc}
      style={{ background: ok ? STATUS.ok : STATUS.warn, color: '#0b0f14' }}
      aria-hidden="true"
    >
      {ok ? '✓' : '!'}
    </span>
  );
}

export default function WhatYoullGet() {
  return (
    <div className={styles.sideCard} data-get-panel="1">
      <h2>What you&rsquo;ll get</h2>
      <p className={styles.getSub}>Judged against what you intended, the way Alan judges.</p>

      <p className={styles.getHead} data-get-section="areas">
        <span className={styles.getLead}>1</span>
        Your photo in Alan&rsquo;s four judgement areas
      </p>
      <div className={styles.getAreas} data-get-areas="1">
        {AREAS.map((a) => (
          <div key={a.name} className={styles.getArea}>
            <Ic ok={a.ok} />
            <div>
              <strong>{a.name}</strong>
              <span>{a.state}</span>
            </div>
          </div>
        ))}
      </div>

      <p className={styles.getHead}>
        <span className={styles.getLead}>2</span>
        See · Feel · Technique at a glance
      </p>
      <div className={styles.getGlance}>
        {GLANCE.map((g) => (
          <div
            key={g.key}
            className={styles.getGlanceCell}
            style={{ borderTopColor: STAGE_COLOURS[g.key] }}
          >
            <p className={styles.getGlanceTitle} style={{ color: STAGE_COLOURS[g.key] }}>{g.title}</p>
            <p className={styles.getGlanceState}>
              <Ic ok={g.ok} />
              <span>{g.state}</span>
            </p>
          </div>
        ))}
      </div>
      <p className={styles.getNote}>Focus, tones, colour and edges are checked at full size.</p>

      <p className={styles.getItem}>
        <span className={styles.getSq}>3</span>
        <span><strong>One main diagnosis</strong>, linked to the lesson that explains it.</span>
      </p>
      <p className={styles.getItem}>
        <span className={styles.getSq}>4</span>
        <span><strong>Up to four ranked edits</strong>, plus one habit for next time you shoot.</span>
      </p>

      <p className={styles.getFoot}>No scores out of ten. A mentor&rsquo;s critique, not a competition mark.</p>
    </div>
  );
}
