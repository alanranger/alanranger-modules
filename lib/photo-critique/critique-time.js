/**
 * Member-facing critique timestamps: "7 Dec, 12:14" in Europe/London.
 */

const LONDON = 'Europe/London';

function formatCritiqueWhen(iso, timeZone = LONDON) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone
  }).format(d);
  return `${day}, ${time}`;
}

module.exports = { formatCritiqueWhen, LONDON };
