import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ChangePasswordBody,
  ConfirmTotpBody,
  ReconfigureTotpBody,
  RevokeOthersResponse,
  SessionInfo,
  SessionsResponse,
  withPasswordConfirmation,
} from './account';

describe('withPasswordConfirmation', () => {
  const schema = z.strictObject({ modId: z.string(), amount: z.number() });
  const confirmed = withPasswordConfirmation(schema);

  it('adds the password and keeps the other fields', () => {
    expect(Object.keys(confirmed.shape)).toEqual(['modId', 'amount', 'password']);
    expect(confirmed.parse({ modId: 'a', amount: 1, password: 'x' })).toEqual({
      modId: 'a',
      amount: 1,
      password: 'x',
    });
  });

  it('refuses the body without the password', () => {
    expect(confirmed.safeParse({ modId: 'a', amount: 1 }).success).toBe(false);
  });

  it('keeps the strictness of the original schema', () => {
    expect(confirmed.safeParse({ modId: 'a', amount: 1, password: 'x', extra: 1 }).success).toBe(
      false,
    );
  });

  it('does not change the original schema', () => {
    expect(Object.keys(schema.shape)).toEqual(['modId', 'amount']);
  });
});

describe('account bodies', () => {
  it('applies the new-password policy only to newPassword', () => {
    expect(
      ChangePasswordBody.safeParse({ password: 'old', newPassword: 'a'.repeat(12) }).success,
    ).toBe(true);
    expect(ChangePasswordBody.safeParse({ password: 'old', newPassword: 'short' }).success).toBe(
      false,
    );
    expect(ChangePasswordBody.safeParse({ newPassword: 'a'.repeat(12) }).success).toBe(false);
  });

  it('asks only for the password to restart the 2FA', () => {
    expect(ReconfigureTotpBody.safeParse({ password: 'x' }).success).toBe(true);
    expect(ReconfigureTotpBody.safeParse({}).success).toBe(false);
  });

  it('checks the code to confirm the 2FA', () => {
    expect(ConfirmTotpBody.safeParse({ code: '123456' }).success).toBe(true);
    expect(ConfirmTotpBody.safeParse({ code: 'abcdef' }).success).toBe(false);
  });
});

describe('SessionInfo', () => {
  const info = {
    id: 3,
    current: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    lastUsedAt: '2026-12-07T12:30:00.000Z',
    browser: 'Firefox',
    os: 'Windows',
  };

  it('accepts the listed fields with ISO UTC dates', () => {
    expect(SessionsResponse.safeParse({ sessions: [info] }).success).toBe(true);
    expect(SessionsResponse.safeParse({ sessions: [] }).success).toBe(true);
  });

  it('refuses a date that is not UTC ISO', () => {
    expect(SessionInfo.safeParse({ ...info, createdAt: '01/12/2026' }).success).toBe(false);
  });

  it('refuses an IP or a token, so they never leave the API', () => {
    expect(SessionInfo.safeParse({ ...info, ip: '203.0.113.7' }).success).toBe(false);
    expect(SessionInfo.safeParse({ ...info, tokenHash: 'abc' }).success).toBe(false);
  });
});

describe('RevokeOthersResponse', () => {
  it('accepts zero or more', () => {
    expect(RevokeOthersResponse.safeParse({ revoked: 0 }).success).toBe(true);
    expect(RevokeOthersResponse.safeParse({ revoked: 2 }).success).toBe(true);
  });

  it.each([-1, 1.5, '2'])('rejects %j', (revoked) => {
    expect(RevokeOthersResponse.safeParse({ revoked }).success).toBe(false);
  });
});
