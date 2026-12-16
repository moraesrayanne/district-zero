import { BACKUP_HOUR, BACKUP_TIME_ZONE, BACKUP_TOLERANCE_MS } from './constants';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BACKUP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

interface CivilDate {
  year: number;
  month: number;
  day: number;
}

function localParts(date: Date) {
  const parts = new Map(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.get(type));
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

// The instant at which the clock of Brasilia reads `hour:00` on that date. The offset comes from
// Intl, never a fixed -03:00 (the same care as the rest of the API).
function instantOf({ year, month, day }: CivilDate, hour: number): Date {
  const wanted = Date.UTC(year, month - 1, day, hour);
  let guess = wanted;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const local = localParts(new Date(guess));
    guess +=
      wanted -
      Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  }
  return new Date(guess);
}

function previousDay({ year, month, day }: CivilDate): CivilDate {
  const date = new Date(Date.UTC(year, month - 1, day - 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function dateKey({ year, month, day }: CivilDate): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface BackupWindow {
  // The Brasilia date of the window, YYYY-MM-DD.
  date: string;
  start: Date;
}

// The latest window of the backup whose tolerance is over: the one that decides whether a backup
// was missed. Before today's tolerance ends, that is still yesterday's, so a missed backup does not
// disappear for two hours when the clock passes 03:00.
export function lastClosedWindow(now: Date): BackupWindow {
  const today = localParts(now);
  const todayStart = instantOf(today, BACKUP_HOUR);
  const civil =
    now.getTime() >= todayStart.getTime() + BACKUP_TOLERANCE_MS ? today : previousDay(today);
  return { date: dateKey(civil), start: instantOf(civil, BACKUP_HOUR) };
}

// The start of the window of a Brasilia date (YYYY-MM-DD), as in `missed:<date>`; null if the text
// is not a date.
export function windowStartOf(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const civil = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  return instantOf(civil, BACKUP_HOUR);
}

export interface BackupWindowSpan {
  // How long before the hour of the backup the window opens.
  lead: number;
  // How long after the hour of the backup the window closes if the backup never finishes.
  tolerance: number;
}

// Whether `now` is inside today's window of the backup (Brasilia date): from `lead` before the
// hour to `tolerance` after it. The window is always today's, so right before midnight the next
// one has not started. Throws on an invalid date.
export function isInBackupWindow(now: Date, { lead, tolerance }: BackupWindowSpan): boolean {
  if (Number.isNaN(now.getTime())) throw new RangeError('now is not a valid date');
  const start = instantOf(localParts(now), BACKUP_HOUR).getTime();
  return now.getTime() >= start - lead && now.getTime() < start + tolerance;
}

// The start (03:00 in Brasilia) of today's window, today being the date of Brasilia.
export function todayWindowStart(now: Date): Date {
  if (Number.isNaN(now.getTime())) throw new RangeError('now is not a valid date');
  return instantOf(localParts(now), BACKUP_HOUR);
}
