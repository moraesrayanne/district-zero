import { describe, expect, it } from 'vitest';

import { digestSecret, isAuthorized } from './auth';
import { TEST_SECRET } from './test-support/constants';

const digest = digestSecret(TEST_SECRET);

describe('isAuthorized', () => {
  it('accepts the right secret', () => {
    expect(isAuthorized(`Bearer ${TEST_SECRET}`, digest)).toBe(true);
  });

  it('ignores the case of the scheme name', () => {
    expect(isAuthorized(`bearer ${TEST_SECRET}`, digest)).toBe(true);
    expect(isAuthorized(`BEARER ${TEST_SECRET}`, digest)).toBe(true);
  });

  it.each([
    ['a missing header', undefined],
    ['an empty header', ''],
    ['another scheme', `Basic ${TEST_SECRET}`],
    ['no scheme', TEST_SECRET],
    ['an empty token', 'Bearer '],
    ['no space after the scheme', 'Bearer'],
    ['an extra space before the token', `Bearer  ${TEST_SECRET}`],
    ['a trailing space', `Bearer ${TEST_SECRET} `],
    ['one character more', `Bearer ${TEST_SECRET}x`],
    ['one character less', `Bearer ${TEST_SECRET.slice(0, -1)}`],
    ['a different secret of the same length', `Bearer ${'y'.repeat(TEST_SECRET.length)}`],
  ])('refuses %s', (_name, header) => {
    expect(isAuthorized(header, digest)).toBe(false);
  });

  it('accepts a secret with base64 punctuation', () => {
    const secret = 'a+b/c==d-e_f.g~h+i/j==k-l_m.n~o+p/q==';
    expect(isAuthorized(`Bearer ${secret}`, digestSecret(secret))).toBe(true);
  });
});
