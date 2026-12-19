import { describe, expect, it } from 'vitest';
import {
  TOTP_WINDOW,
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  generateTotp,
  timeStep,
  verifyTotp,
} from './totp';

// The RFC 6238 test key: the ASCII digits 1234567890 twice.
const RFC_SECRET = Buffer.from('1234567890'.repeat(2));
const at = (seconds: number) => new Date(seconds * 1000);

describe('generateTotp', () => {
  // RFC 6238, Appendix B (SHA-1), cut to the last 6 of the 8 digits the RFC prints.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('matches the RFC 6238 vector at T = %i s', (seconds, expected) => {
    expect(generateTotp(RFC_SECRET, timeStep(at(seconds)))).toBe(expected);
  });

  it('keeps the leading zeros', () => {
    expect(generateTotp(RFC_SECRET, timeStep(at(1111111109)))).toHaveLength(6);
  });
});

describe('timeStep', () => {
  it('changes exactly every 30 seconds', () => {
    expect(timeStep(at(0))).toBe(0);
    expect(timeStep(at(29.999))).toBe(0);
    expect(timeStep(at(30))).toBe(1);
    expect(timeStep(at(59))).toBe(1);
  });
});

describe('verifyTotp', () => {
  const now = at(1_700_000_010);
  const step = timeStep(now);
  const codeAt = (offset: number) => generateTotp(RFC_SECRET, step + offset);
  const verify = (code: string, lastStep: number | null = null) =>
    verifyTotp({ secret: RFC_SECRET, code, now, lastStep });

  it.each([-1, 0, 1])('accepts the code of the step at offset %i', (offset) => {
    expect(verify(codeAt(offset))).toBe(step + offset);
  });

  it.each([-2, 2, -3, 3])('refuses the code of the step at offset %i', (offset) => {
    expect(verify(codeAt(offset))).toBeUndefined();
  });

  it('has a window of one step on each side', () => {
    expect(TOTP_WINDOW).toBe(1);
  });

  it('refuses a wrong code and a malformed one', () => {
    const wrong = codeAt(0) === '000000' ? '000001' : '000000';

    expect(verify(wrong)).toBeUndefined();
    expect(verify('')).toBeUndefined();
    expect(verify('12345')).toBeUndefined();
    expect(verify(`${codeAt(0)}0`)).toBeUndefined();
  });

  it('refuses a code whose step is equal to the last accepted one', () => {
    expect(verify(codeAt(0), step)).toBeUndefined();
  });

  it('refuses a code whose step is older than the last accepted one', () => {
    expect(verify(codeAt(-1), step)).toBeUndefined();
    expect(verify(codeAt(0), step + 1)).toBeUndefined();
  });

  it('accepts a code whose step is newer than the last accepted one', () => {
    expect(verify(codeAt(1), step)).toBe(step + 1);
    expect(verify(codeAt(0), step - 1)).toBe(step);
  });

  it('does not accept a code made with another secret', () => {
    const other = generateTotp(Buffer.alloc(20, 3), step);

    expect(verify(other)).toBeUndefined();
  });
});

describe('base32', () => {
  // RFC 4648 section 10, without the padding.
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes and decodes %j', (text, encoded) => {
    expect(base32Encode(Buffer.from(text))).toBe(encoded);
    expect(base32Decode(encoded).toString()).toBe(text);
  });

  it('gives 32 characters for 20 bytes and survives a round trip', () => {
    const bytes = Buffer.from(Array.from({ length: 20 }, (_, i) => (i * 37 + 11) % 256));

    expect(base32Encode(bytes)).toHaveLength(32);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
  });

  it('refuses a character outside the alphabet', () => {
    expect(() => base32Decode('MZXW1')).toThrow('not a Base32 text');
  });
});

describe('buildOtpauthUri', () => {
  it('carries the issuer, the account and the fixed parameters', () => {
    expect(buildOtpauthUri({ username: 'ana', secret: 'MZXW6YTB' })).toBe(
      'otpauth://totp/District%20Zero:ana?secret=MZXW6YTB&issuer=District%20Zero' +
        '&algorithm=SHA1&digits=6&period=30',
    );
  });

  it('escapes the account name', () => {
    const uri = buildOtpauthUri({ username: 'a b&c:d/e?f', secret: 'MZXW6YTB' });

    expect(uri).toContain('/District%20Zero:a%20b%26c%3Ad%2Fe%3Ff?');
    expect(new URL(uri).searchParams.get('issuer')).toBe('District Zero');
    expect([...new URL(uri).searchParams.keys()]).toEqual([
      'secret',
      'issuer',
      'algorithm',
      'digits',
      'period',
    ]);
  });
});
