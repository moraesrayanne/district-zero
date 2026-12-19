export type ParseFailure = 'format' | 'decimals' | 'too-large';

export type ParseResult = { ok: true; value: number | null } | { ok: false; reason: ParseFailure };

const THOUSANDS_ONLY = /^\d{1,3}(\.\d{3})+$/;
const GROUPED_INTEGER = /^\d{1,3}(\.\d{3})*$/;
const PLAIN_DECIMAL = /^\d*(\.\d*)?$/;
const PENDING = /^-?,?$/;

// A sign or a comma typed alone: the person is still writing the number.
export function isPendingInput(text: string): boolean {
  return text.length > 0 && PENDING.test(text.trim());
}

function normalize(unsigned: string): string | null {
  if (unsigned.includes(',')) {
    const parts = unsigned.split(',');
    if (parts.length !== 2) return null;
    const [integer = '', fraction = ''] = parts;
    if (!/^\d*$/.test(fraction)) return null;
    if (integer.includes('.') && !GROUPED_INTEGER.test(integer)) return null;
    if (!integer.includes('.') && !/^\d*$/.test(integer)) return null;
    return `${integer.replaceAll('.', '') || '0'}.${fraction}`;
  }

  // "1.234" is a thousand separator in pt-BR; "1234.5" and "1.5" are pasted decimals.
  if (THOUSANDS_ONLY.test(unsigned)) return unsigned.replaceAll('.', '');
  if (!PLAIN_DECIMAL.test(unsigned) || unsigned === '' || unsigned === '.') return null;
  return unsigned.startsWith('.') ? `0${unsigned}` : unsigned;
}

export function parseDecimalInput(text: string, decimals: number): ParseResult {
  const trimmed = text.replace(/\s/g, '');
  if (trimmed === '') return { ok: true, value: null };

  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const normalized = normalize(unsigned);
  if (normalized === null) return { ok: false, reason: 'format' };

  const fraction = (normalized.split('.')[1] ?? '').replace(/0+$/, '');
  if (fraction.length > decimals) return { ok: false, reason: 'decimals' };

  const magnitude = Number(normalized);
  if (!Number.isFinite(magnitude) || magnitude > Number.MAX_SAFE_INTEGER) {
    return { ok: false, reason: 'too-large' };
  }

  // `+ 0` turns -0 into 0.
  return { ok: true, value: (negative ? -magnitude : magnitude) + 0 };
}

export function countDecimals(value: number): number {
  if (!Number.isFinite(value) || Number.isInteger(value)) return 0;
  const [mantissa = '', exponent] = value.toString().split('e');
  const fraction = mantissa.split('.')[1]?.length ?? 0;
  return Math.max(0, fraction - Number(exponent ?? 0));
}

// Works on the decimal digits, so 0.1 + 0.2 gives 0.3 and not 0.30000000000000004.
export function addExact(value: number, delta: number): number {
  const digits = Math.max(countDecimals(value), countDecimals(delta));
  return Number((value + delta).toFixed(digits)) + 0;
}

export function clamp(value: number, min?: number, max?: number): number {
  if (min !== undefined && value < min) return min;
  if (max !== undefined && value > max) return max;
  return value;
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatDecimalInput(
  value: number | null | undefined,
  decimals: number,
  grouping = false,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  const key = `${decimals}:${grouping}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('pt-BR', {
      maximumFractionDigits: decimals,
      useGrouping: grouping,
    });
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}
