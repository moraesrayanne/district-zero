import { describe, expect, it } from 'vitest';
import { LOG_LINE_MAX_LENGTH, REDACTED, sanitizeLogLine } from './sanitize';

const ESC = String.fromCharCode(27);

describe('sanitizeLogLine', () => {
  it('leaves an ordinary line as it is', () => {
    const line = 'LOG  : General      f:0 st:225> Loading world: 25%';

    expect(sanitizeLogLine(line)).toBe(line);
  });

  it('removes color sequences and control characters', () => {
    const line = `${ESC}[31mFailed${ESC}[0m to load\u0000 the\u0007 world\r`;

    expect(sanitizeLogLine(line)).toBe('Failed to load the world');
  });

  it.each([
    ['RCONPassword=abc123', `RCONPassword=${REDACTED}`],
    ['Password=abc123', `Password=${REDACTED}`],
    ['password = abc123 next', `password = ${REDACTED} next`],
    ['db_pwd=abc123', `db_pwd=${REDACTED}`],
    ['SteamToken=abc123;', `SteamToken=${REDACTED};`],
    ['client_secret="two words"', `client_secret=${REDACTED}`],
    ['{"password":"abc123"}', `{"password":${REDACTED}}`],
    ["MySECRET='abc 123' rest", `MySECRET=${REDACTED} rest`],
  ])('hides the value in %s', (line, expected) => {
    const clean = sanitizeLogLine(line);

    expect(clean).toBe(expected);
    expect(clean).not.toContain('abc123');
  });

  it('hides more than one value in the same line', () => {
    expect(sanitizeLogLine('a Password=one b token=two c')).toBe(
      `a Password=${REDACTED} b token=${REDACTED} c`,
    );
  });

  it('cuts a long line, with an ellipsis, at 500 characters', () => {
    const clean = sanitizeLogLine('x'.repeat(5_000));

    expect(clean).toHaveLength(LOG_LINE_MAX_LENGTH);
    expect(clean.endsWith('...')).toBe(true);
  });

  it('does not take long to answer a line made to slow a pattern down', () => {
    const started = Date.now();
    sanitizeLogLine('a'.repeat(16_000));
    sanitizeLogLine('pa-'.repeat(6_000));

    expect(Date.now() - started).toBeLessThan(500);
  });
});
