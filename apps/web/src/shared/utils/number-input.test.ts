import { describe, expect, it } from 'vitest';

import {
  addExact,
  clamp,
  countDecimals,
  formatDecimalInput,
  isPendingInput,
  parseDecimalInput,
} from './number-input';

describe('parseDecimalInput', () => {
  it.each([
    ['1,5', 1, 1.5],
    ['1.234,5', 1, 1234.5],
    ['1234.5', 1, 1234.5],
    ['1.5', 1, 1.5],
    ['1.234', 0, 1234],
    ['1.234.567', 0, 1234567],
    ['12345', 0, 12345],
    ['-2,25', 2, -2.25],
    [' 1 234 ', 0, 1234],
    ['1,', 1, 1],
    [',5', 1, 0.5],
    ['1,50', 1, 1.5],
  ])('reads %j as a number (%i decimals)', (text, decimals, expected) => {
    expect(parseDecimalInput(text, decimals)).toEqual({ ok: true, value: expected });
  });

  it('turns an empty text into null', () => {
    expect(parseDecimalInput('', 0)).toEqual({ ok: true, value: null });
    expect(parseDecimalInput('   ', 0)).toEqual({ ok: true, value: null });
  });

  it('never returns -0', () => {
    const result = parseDecimalInput('-0', 0);

    expect(result.ok && Object.is(result.value, -0)).toBe(false);
    expect(result).toEqual({ ok: true, value: 0 });
  });

  it.each([
    'abc',
    '1,2,3',
    '1.2.3',
    '1.23,4',
    '12.3456,7',
    '--1',
    '1-',
    '1e3',
    '0x10',
    '+1',
    '.',
    '-',
  ])('refuses %j as malformed', (text) => {
    expect(parseDecimalInput(text, 2)).toEqual({ ok: false, reason: 'format' });
  });

  it('refuses more decimal places than allowed, ignoring trailing zeros', () => {
    expect(parseDecimalInput('1,55', 1)).toEqual({ ok: false, reason: 'decimals' });
    expect(parseDecimalInput('1,5', 0)).toEqual({ ok: false, reason: 'decimals' });
    expect(parseDecimalInput('1,50', 1)).toEqual({ ok: true, value: 1.5 });
  });

  it('refuses numbers beyond the safe integer limit', () => {
    expect(parseDecimalInput('9007199254740991', 0)).toEqual({
      ok: true,
      value: Number.MAX_SAFE_INTEGER,
    });
    expect(parseDecimalInput('9007199254740992', 0)).toEqual({ ok: false, reason: 'too-large' });
    expect(parseDecimalInput('-9007199254740993', 0)).toEqual({ ok: false, reason: 'too-large' });
    expect(parseDecimalInput(`1${'0'.repeat(400)}`, 0)).toEqual({ ok: false, reason: 'too-large' });
  });
});

describe('isPendingInput', () => {
  it.each(['-', ',', '-,'])('treats %j as still being typed', (text) => {
    expect(isPendingInput(text)).toBe(true);
  });

  it.each(['', '1', '-1', '1,'])('does not treat %j as pending', (text) => {
    expect(isPendingInput(text)).toBe(false);
  });
});

describe('addExact', () => {
  it('adds decimals without rounding noise', () => {
    expect(addExact(0.1, 0.2)).toBe(0.3);
    expect(addExact(1.1, -0.1)).toBe(1);
    expect(addExact(0.7, 0.1)).toBe(0.8);
    expect(addExact(5, 1)).toBe(6);
  });

  it('returns 0 and not -0', () => {
    expect(Object.is(addExact(-1, 1), 0)).toBe(true);
  });
});

describe('countDecimals', () => {
  it.each([
    [1, 0],
    [0.1, 1],
    [1.25, 2],
    [1e-7, 7],
    [Number.NaN, 0],
  ])('counts the decimals of %d', (value, expected) => {
    expect(countDecimals(value)).toBe(expected);
  });
});

describe('clamp', () => {
  it('keeps the value inside the limits that exist', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(clamp(-100)).toBe(-100);
  });
});

describe('formatDecimalInput', () => {
  it('uses the decimal comma and drops useless zeros', () => {
    expect(formatDecimalInput(1.5, 1)).toBe('1,5');
    expect(formatDecimalInput(2, 2)).toBe('2');
    expect(formatDecimalInput(1.256, 2)).toBe('1,26');
  });

  it('groups thousands only when asked', () => {
    expect(formatDecimalInput(1234.5, 1)).toBe('1234,5');
    expect(formatDecimalInput(1234.5, 1, true)).toBe('1.234,5');
  });

  it('is empty for a missing value', () => {
    expect(formatDecimalInput(null, 1)).toBe('');
    expect(formatDecimalInput(undefined, 1)).toBe('');
    expect(formatDecimalInput(Number.NaN, 1)).toBe('');
  });
});
