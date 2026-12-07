import { segmentsWithColourTestLink } from '../../lib/photo-critique/critique-text';

const DEFAULT_LINK = { color: '#E57200', textDecoration: 'none' };

export default function CritiqueInlineText({ text, linkStyle }) {
  if (text == null || text === '') return null;
  const style = linkStyle || DEFAULT_LINK;
  const segments = segmentsWithColourTestLink(text);
  return (
    <>
      {segments.map((seg, i) => (
        seg.type === 'link' ? (
          <a key={i} href={seg.href} target="_blank" rel="noreferrer" style={style}>{seg.value}</a>
        ) : (
          <span key={i}>{seg.value}</span>
        )
      ))}
    </>
  );
}