import { useEffect, useState } from 'react';

const FONT = 'Arial, Helvetica, sans-serif';
const OK = '#22c55e';
const WARN = '#f59e0b';
const H = '#e6ebf1';
const MUT = '#9ca3af';
const LINE = '#2a3542';

const css = `
.ar-mf-fb{display:flex;gap:8px;margin-top:10px;align-items:center;flex-wrap:wrap}
.ar-mf-btn{background:transparent;border:1px solid ${LINE};color:${H};border-radius:16px;padding:5px 12px;font:700 12.5px ${FONT};cursor:pointer}
.ar-mf-btn.yes{border-color:${OK};color:${OK};background:#0f2a1a}
.ar-mf-btn.no{border-color:${WARN};color:${WARN};background:#2a1f0f}
.ar-mf-btn:disabled{opacity:.55;cursor:default}
.ar-mf-cmt{width:100%;margin-top:8px;background:#0f151c;border:1px solid ${LINE};border-radius:6px;color:${H};padding:8px;font:13px ${FONT};min-height:54px;box-sizing:border-box}
.ar-mf-lbl{font-size:12px;color:${MUT};margin-top:8px}
`;

function isNo(mark) {
  return mark === 'not_right' || mark === 'wrong';
}

/** Member result card actions: Agree / Not right / + Comment. */
export default function PointMarkActions({
  mark,
  locked = false,
  onMark,
  onComment,
  onDone,
  agreeId,
  notRightId,
  commentId
}) {
  const value = mark || {};
  const kind = value.mark || null;
  const comment = value.comment || value.note || value.correction || '';
  const [showCmt, setShowCmt] = useState(!!comment || isNo(kind) || !!value.openComment);
  useEffect(() => {
    if (comment || isNo(kind) || value.openComment) setShowCmt(true);
  }, [comment, kind, value.openComment]);

  function saveComment(el, done) {
    if (locked) return;
    onComment?.(el?.value ?? comment);
    if (done) onDone?.();
  }

  return (
    <span onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="ar-mf-fb">
        <button
          type="button"
          className={`ar-mf-btn${kind === 'agree' ? ' yes' : ''}`}
          disabled={locked}
          data-testid={agreeId}
          onClick={() => onMark?.('agree')}
        >
          ✓ Agree
        </button>
        <button
          type="button"
          className={`ar-mf-btn${isNo(kind) ? ' no' : ''}`}
          disabled={locked}
          data-testid={notRightId}
          onClick={() => onMark?.('not_right')}
        >
          ✗ Not right
        </button>
        <button
          type="button"
          className="ar-mf-btn"
          disabled={locked}
          data-testid={commentId}
          onClick={() => setShowCmt((v) => !v)}
        >
          + Comment
        </button>
      </div>
      {showCmt || isNo(kind) ? (
        <>
          <div className="ar-mf-lbl">{isNo(kind) ? "What's actually going on? (optional)" : 'Comment (optional)'}</div>
          <textarea
            className="ar-mf-cmt"
            disabled={locked}
            value={comment}
            onChange={(e) => onComment?.(e.target.value)}
            onBlur={(e) => saveComment(e.target)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                saveComment(e.currentTarget, true);
                e.currentTarget.blur();
              }
            }}
          />
        </>
      ) : null}
    </span>
  );
}
