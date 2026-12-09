import { isSameDayInSaoPaulo, APP_TIME_ZONE } from '@/shared/utils/datetime';

const DAY_MS = 24 * 60 * 60_000;

const dayOf = new Intl.DateTimeFormat('pt-BR', {
  timeZone: APP_TIME_ZONE,
  weekday: 'long',
  day: '2-digit',
  month: 'short',
});
const yearOf = new Intl.DateTimeFormat('pt-BR', { timeZone: APP_TIME_ZONE, year: 'numeric' });

// "sexta, 05 dez": the weekday without "-feira" and the month without the dot.
function longDay(date: Date): string {
  const parts = Object.fromEntries(
    dayOf.formatToParts(date).map((part) => [part.type, part.value]),
  );
  const weekday = (parts.weekday ?? '').replace('-feira', '');
  const month = (parts.month ?? '').replace('.', '');
  return `${weekday}, ${parts.day ?? ''} ${month}`;
}

// "Hoje · sexta, 05 dez", "Ontem · quinta, 04 dez", "quarta, 26 nov" (and the year when it is
// not this one), always by the calendar of São Paulo.
export function dayLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  if (isSameDayInSaoPaulo(date, now)) return `Hoje · ${longDay(date)}`;
  if (isSameDayInSaoPaulo(date, new Date(now.getTime() - DAY_MS))) {
    return `Ontem · ${longDay(date)}`;
  }
  const year = yearOf.format(date);
  return year === yearOf.format(now) ? longDay(date) : `${longDay(date)} ${year}`;
}

export interface Day<T> {
  label: string;
  items: T[];
}

// Consecutive items of the same day, in the order they came (newest first).
export function groupByDay<T extends { at: string }>(items: readonly T[], now: Date): Day<T>[] {
  const days: Day<T>[] = [];
  let last: T | undefined;
  for (const item of items) {
    const current = days.at(-1);
    if (current && last && isSameDayInSaoPaulo(last.at, item.at)) current.items.push(item);
    else days.push({ label: dayLabel(item.at, now), items: [item] });
    last = item;
  }
  return days;
}
