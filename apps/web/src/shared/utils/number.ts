import { EMPTY_VALUE } from './datetime';

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
const BYTES_BASE = 1024;

const formatters = new Map<string, Intl.NumberFormat>();

function getFormatter(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  const cached = formatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat('pt-BR', options);
  formatters.set(key, formatter);
  return formatter;
}

function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value);
}

export function formatNumber(value: number | null | undefined, maximumFractionDigits = 1): string {
  if (isMissing(value)) return EMPTY_VALUE;
  return getFormatter({ maximumFractionDigits }).format(value);
}

export function formatPercent(value: number | null | undefined, maximumFractionDigits = 1): string {
  if (isMissing(value)) return EMPTY_VALUE;
  return `${getFormatter({ maximumFractionDigits }).format(value)}%`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (isMissing(bytes) || bytes < 0) return EMPTY_VALUE;

  let unit = 0;
  let scaled = bytes;
  while (unit < BYTE_UNITS.length - 1 && Math.round(scaled * 10) / 10 >= BYTES_BASE) {
    scaled /= BYTES_BASE;
    unit += 1;
  }

  const digits = unit === 0 ? 0 : 1;
  const text = getFormatter({ maximumFractionDigits: digits, useGrouping: false }).format(scaled);
  return `${text} ${BYTE_UNITS[unit]}`;
}

export function formatRate(bytesPerSecond: number | null | undefined): string {
  const text = formatBytes(bytesPerSecond);
  return text === EMPTY_VALUE ? text : `${text}/s`;
}
