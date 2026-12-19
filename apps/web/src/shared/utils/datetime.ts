export const APP_TIME_ZONE = 'America/Sao_Paulo';

export const EMPTY_VALUE = '—';

export type DateInput = Date | string | null | undefined;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const RELATIVE_LIMIT_DAYS = 7;

const partsFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const relativeFormatter = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'always' });

const MISSING_ZONE = /^\d{4}-\d{2}-\d{2}T[\d:.]+$/;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined) return null;
  // The API always sends UTC; without a designator JavaScript would read the text as local time.
  const input = typeof value === 'string' && MISSING_ZONE.test(value) ? `${value}Z` : value;
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

interface SaoPauloParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

function getParts(date: Date): SaoPauloParts {
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }
  return {
    year: parts.year ?? '',
    month: parts.month ?? '',
    day: parts.day ?? '',
    hour: parts.hour ?? '',
    minute: parts.minute ?? '',
  };
}

function calendarDay(parts: SaoPauloParts): number {
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}

function formatParts(parts: SaoPauloParts): string {
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

export function formatDateTime(value: DateInput): string {
  const date = toDate(value);
  if (!date) return EMPTY_VALUE;
  return formatParts(getParts(date));
}

export function formatTime(value: DateInput): string {
  const date = toDate(value);
  if (!date) return EMPTY_VALUE;
  const { hour, minute } = getParts(date);
  return `${hour}:${minute}`;
}

export function isSameDayInSaoPaulo(a: DateInput, b: DateInput): boolean {
  const first = toDate(a);
  const second = toDate(b);
  if (!first || !second) return false;
  return calendarDay(getParts(first)) === calendarDay(getParts(second));
}

export function formatRelative(value: DateInput, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return EMPTY_VALUE;

  const elapsed = now.getTime() - date.getTime();
  if (elapsed < MINUTE_MS) return 'agora';
  if (elapsed < HOUR_MS) return `há ${Math.floor(elapsed / MINUTE_MS)} min`;

  const parts = getParts(date);
  const days = Math.round((calendarDay(getParts(now)) - calendarDay(parts)) / DAY_MS);
  if (days === 0) return `há ${Math.floor(elapsed / HOUR_MS)} h`;
  if (days === 1) return `ontem às ${parts.hour}:${parts.minute}`;
  if (days <= RELATIVE_LIMIT_DAYS) return relativeFormatter.format(-days, 'day');
  return formatParts(parts);
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return EMPTY_VALUE;

  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);

  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  if (minutes > 0) return `${minutes} min`;
  return 'menos de 1 min';
}
