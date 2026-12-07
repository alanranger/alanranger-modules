import brand from '../lib/brand-logo';
import styles from './BrandLogo.module.css';

function widthFor(size) {
  if (size === 'results') return brand.WIDTH_RESULTS;
  return brand.WIDTH_UPLOAD;
}

export default function BrandLogo({ size = 'upload' }) {
  const width = widthFor(size);
  return (
    <a
      className={styles.link}
      href={brand.HOME_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-brand-logo="1"
      style={{ ['--ar-brand-w']: `${width}px`, opacity: brand.OPACITY }}
    >
      <img className={styles.onDark} src={brand.WHITE_SRC} alt={brand.ALT} />
      <img className={styles.onLight} src={brand.BLACK_SRC} alt="" aria-hidden="true" />
    </a>
  );
}

export function BrandRow({ children, size = 'upload', spaced = false }) {
  const rowClass = spaced ? `${styles.row} ${styles.rowSpaced}` : styles.row;
  return (
    <div className={rowClass}>
      {children}
      <BrandLogo size={size} />
    </div>
  );
}
