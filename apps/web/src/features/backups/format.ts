import { formatTime } from '@/shared/utils/datetime';

const TIME_ZONE = 'America/Sao_Paulo';
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DAY_MS = 24 * 60 * 60 * 1000;

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function dayOf(date: Date) {
  const parts = Object.fromEntries(
    dayFormatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

// "Hoje, 03:00", "Ontem, 03:00" or "03 dez, 03:00", by the calendar of Brasilia and against the
// clock of the server, so the screen and the alerts agree on what "today" is.
export function formatRunDate(startedAt: string, serverNow: string): string {
  const started = new Date(startedAt);
  const target = dayOf(started);
  const today = dayOf(new Date(serverNow));
  const daysAgo = Math.round(
    (Date.UTC(today.year, today.month - 1, today.day) -
      Date.UTC(target.year, target.month - 1, target.day)) /
      DAY_MS,
  );
  const time = formatTime(startedAt);
  if (daysAgo === 0) return `Hoje, ${time}`;
  if (daysAgo === 1) return `Ontem, ${time}`;
  return `${String(target.day).padStart(2, '0')} ${MONTHS[target.month - 1] ?? ''}, ${time}`;
}

export function isToday(startedAt: string, serverNow: string): boolean {
  return formatRunDate(startedAt, serverNow).startsWith('Hoje');
}
