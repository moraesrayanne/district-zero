import { describe, expect, it } from 'vitest';

import {
  CurrentPassword,
  FirstAccessTotpResponse,
  LoginBody,
  LoginResponse,
  Password,
  SessionState,
  TotpBody,
  TotpCode,
  Username,
} from './auth';

describe('Username', () => {
  it('accepts ana.souza', () => {
    expect(Username.parse('ana.souza')).toBe('ana.souza');
  });

  it('lowercases before checking', () => {
    expect(Username.parse('Ana')).toBe('ana');
  });

  it.each(['a', 'ab', 'ana souza', 'anaç', 'ana@dz', 'a'.repeat(33), ''])('rejects %j', (value) => {
    expect(Username.safeParse(value).success).toBe(false);
  });

  it('accepts the 3 and 32 character limits', () => {
    expect(Username.safeParse('abc').success).toBe(true);
    expect(Username.safeParse('a'.repeat(32)).success).toBe(true);
  });
});

describe('Password', () => {
  it('rejects 11 characters and accepts 12', () => {
    expect(Password.safeParse('a'.repeat(11)).success).toBe(false);
    expect(Password.safeParse('a'.repeat(12)).success).toBe(true);
  });

  it('accepts spaces and no composition rules', () => {
    expect(Password.safeParse('correct horse battery').success).toBe(true);
    expect(Password.safeParse('            ').success).toBe(true);
  });

  it('accepts 128 characters and rejects 129', () => {
    expect(Password.safeParse('a'.repeat(128)).success).toBe(true);
    expect(Password.safeParse('a'.repeat(129)).success).toBe(false);
  });
});

describe('CurrentPassword', () => {
  it('only checks that it is text of 1 to 128 characters', () => {
    expect(CurrentPassword.safeParse('x').success).toBe(true);
    expect(CurrentPassword.safeParse('a'.repeat(128)).success).toBe(true);
    expect(CurrentPassword.safeParse('').success).toBe(false);
    expect(CurrentPassword.safeParse('a'.repeat(129)).success).toBe(false);
  });
});

describe('TotpCode', () => {
  it('accepts exactly 6 digits', () => {
    expect(TotpCode.safeParse('012345').success).toBe(true);
  });

  it.each(['12345', '1234567', '12a456', '123 56', '123456\n', 123456])('rejects %j', (value) => {
    expect(TotpCode.safeParse(value).success).toBe(false);
  });
});

describe('SessionState', () => {
  it.each([
    { state: 'anonymous' },
    { state: 'anonymous', reason: 'expired' },
    { state: 'totp_required' },
    { state: 'first_access', step: 'password' },
    { state: 'first_access', step: 'totp' },
    { state: 'active', user: { id: 1, username: 'ana', role: 'admin' } },
    { state: 'active', user: { id: 2, username: 'bia', role: 'operator' } },
  ])('accepts %j', (value) => {
    expect(SessionState.safeParse(value).success).toBe(true);
  });

  it.each([
    { state: 'active' },
    { state: 'active', user: { id: 1 } },
    { state: 'active', user: { id: 1, username: 'ana' } },
    { state: 'active', user: { id: 1, username: 'ana', role: 'root' } },
    { state: 'active', user: { id: 1, username: 'ana', role: 'Admin' } },
    { state: 'first_access' },
    { state: 'first_access', step: 'done' },
    { state: 'anonymous', reason: 'other' },
    { state: 'unknown' },
    {},
  ])('rejects %j', (value) => {
    expect(SessionState.safeParse(value).success).toBe(false);
  });

  it('refuses extra fields, so nothing leaks through a response', () => {
    const value = {
      state: 'active',
      user: { id: 1, username: 'ana', role: 'admin', passwordHash: 'x' },
    };

    expect(SessionState.safeParse(value).success).toBe(false);
  });
});

describe('route bodies', () => {
  it('lowercases the username in the login body', () => {
    expect(LoginBody.parse({ username: 'Ana', password: 'x' })).toEqual({
      username: 'ana',
      password: 'x',
    });
  });

  it('does not apply the new-password policy to the login password', () => {
    expect(LoginBody.safeParse({ username: 'ana', password: 'short' }).success).toBe(true);
  });

  it.each(['totp', 'first_access'])('accepts next=%s', (next) => {
    expect(LoginResponse.safeParse({ next }).success).toBe(true);
  });

  it('rejects an unknown next step', () => {
    expect(LoginResponse.safeParse({ next: 'active' }).success).toBe(false);
  });

  it('checks the code in the TOTP body', () => {
    expect(TotpBody.safeParse({ code: '123456' }).success).toBe(true);
    expect(TotpBody.safeParse({ code: '12345' }).success).toBe(false);
  });

  it('requires the secret and the URI in the enrollment response', () => {
    const value = { otpauthUri: 'otpauth://totp/DZ:ana?secret=ABCDEFGH', secret: 'ABCDEFGH' };

    expect(FirstAccessTotpResponse.safeParse(value).success).toBe(true);
    expect(FirstAccessTotpResponse.safeParse({ secret: 'ABCDEFGH' }).success).toBe(false);
    expect(
      FirstAccessTotpResponse.safeParse({ ...value, otpauthUri: 'https://example.test' }).success,
    ).toBe(false);
  });
});
