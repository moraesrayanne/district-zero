import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import {
  LIVE_LOG_LINE_MAX_LENGTH,
  LOG_LINE_MAX_LENGTH,
  REDACTED,
  sanitizeLiveLogLine,
  sanitizeLogLine,
} from './sanitize';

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

// Documentation ranges (RFC 5737 and RFC 3849) and made-up identifiers.
const STEAM_ID = '76561190000000001';
const SAMPLES = [
  '2026-12-05_18-43_DebugLog-server.txt',
  'startup.stderr.txt',
  'startup.stdout.txt',
];

describe('sanitizeLiveLogLine', () => {
  it('leaves an ordinary line as it is, with the names of the players', () => {
    const line =
      '[05-12-26 20:22:10.123] LOG  : General f:0> "Player One" fully connected (1,2,0).';

    expect(sanitizeLiveLogLine(line)).toBe(line);
  });

  it('does the same cleaning as sanitizeLogLine (escapes, control characters, passwords)', () => {
    const line = `${ESC}[31mRCONPassword=abc123${ESC}[0m\u0007 ok`;

    expect(sanitizeLiveLogLine(line)).toBe(`RCONPassword=${REDACTED} ok`);
  });

  it.each([
    ['joined from 203.0.113.9', `joined from ${REDACTED}`],
    ['joined from 203.0.113.9:16261 ok', `joined from ${REDACTED} ok`],
    ['ip=198.51.100.7, port=1', `ip=${REDACTED}, port=1`],
    ['(203.0.113.9)', `(${REDACTED})`],
    ['/203.0.113.9:54321', `/${REDACTED}`],
    ['a 203.0.113.9 b 198.51.100.7 c', `a ${REDACTED} b ${REDACTED} c`],
    ['from 255.255.255.255', `from ${REDACTED}`],
    ['from 0.0.0.0 and 127.0.0.1', `from ${REDACTED} and ${REDACTED}`],
    ['from 2001:db8::1', `from ${REDACTED}`],
    ['from 2001:db8:85a3:0:0:8a2e:370:7334', `from ${REDACTED}`],
    ['from [2001:db8::ff00:42:8329]:16261', `from [${REDACTED}]:16261`],
    ['from ::1', `from ${REDACTED}`],
    ['from ::ffff:203.0.113.9', `from ::ffff:${REDACTED}`],
    ['from fe80::1', `from ${REDACTED}`],
    [`Steam ID ${STEAM_ID} joined`, `Steam ID ${REDACTED} joined`],
    [`${STEAM_ID}/${STEAM_ID}`, `${REDACTED}/${REDACTED}`],
  ])('hides the personal data in %s', (line, expected) => {
    expect(sanitizeLiveLogLine(line)).toBe(expected);
  });

  it.each([
    'Starting Project Zomboid server 42.13.1',
    'build 41.78.16 of 2026-12-05',
    '[05-12-26 20:14:01.123] LOG  : General f:0 st:225> Loading world',
    'clock 20:14:01 and 7:5:3',
    'version 1.2.3.4.5 is not an address',
    'number 256.1.1.1 is not either',
    'port 16261 and id 12345678901234567',
    'SteamIDs 7656118000000000000 and 765611900000000012 are not ids',
    'Lua error in Foo::bar at media/lua/shared/File.lua:42',
    'a:b:c and ::: and :: alone',
  ])('does not change %s', (line) => {
    expect(sanitizeLiveLogLine(line)).toBe(line);
  });

  it('keeps up to 2,000 characters and cuts the rest with an ellipsis', () => {
    expect(sanitizeLiveLogLine('x'.repeat(2_000))).toHaveLength(LIVE_LOG_LINE_MAX_LENGTH);
    const cut = sanitizeLiveLogLine('x'.repeat(9_000));

    expect(cut).toHaveLength(LIVE_LOG_LINE_MAX_LENGTH);
    expect(cut.endsWith('...')).toBe(true);
  });

  it('hides an address even when it sits right before the cut', () => {
    const clean = sanitizeLiveLogLine(`${'x'.repeat(1_990)} 203.0.113.9 tail`);

    expect(clean).not.toContain('203.0');
    expect(clean).not.toContain('3.9');
  });

  it('does not take long to answer lines made to slow the patterns down', () => {
    const started = Date.now();
    sanitizeLiveLogLine('1.'.repeat(8_000));
    sanitizeLiveLogLine('a:'.repeat(8_000));
    sanitizeLiveLogLine('ab::'.repeat(4_000));
    sanitizeLiveLogLine('2001:db8:'.repeat(2_000));
    sanitizeLiveLogLine('7656119'.repeat(2_000));

    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('leaves no address or SteamID in any line of the real samples, and does not change lines without one', () => {
    const leftovers = /(?:\d{1,3}\.){3}\d{1,3}|7656119\d{10}/;
    let lines = 0;
    for (const name of SAMPLES) {
      for (const raw of readSampleLines('logs', name)) {
        const clean = sanitizeLiveLogLine(raw);
        lines += 1;
        expect(clean).not.toMatch(leftovers);
        if (
          !leftovers.test(raw) &&
          raw.length <= 2_000 &&
          !/password|pwd|token|secret/i.test(raw)
        ) {
          // eslint-disable-next-line no-control-regex -- samples may carry escapes that are removed on purpose
          if (!/[\u0000-\u001f\u007f-\u009f]/.test(raw)) expect(clean).toBe(raw);
        }
      }
    }
    expect(lines).toBeGreaterThan(1_000);
  });
});
