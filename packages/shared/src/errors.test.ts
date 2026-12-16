import { describe, expect, it } from 'vitest';

import {
  AccountLockedDetails,
  AutoShutdownInvalidDetails,
  BackupRunningDetails,
  ERROR_CODES,
  ErrorCode,
  ErrorResponse,
  ValidationIssue,
} from './errors';

describe('ErrorCode', () => {
  it.each(ERROR_CODES)('accepts %s', (code) => {
    expect(ErrorCode.safeParse(code).success).toBe(true);
  });

  it.each(['SOMETHING_ELSE', 'not_found', '', 404, null])('rejects %j', (value) => {
    expect(ErrorCode.safeParse(value).success).toBe(false);
  });
});

describe('ErrorResponse', () => {
  it.each([
    { code: 'NOT_FOUND', message: 'Route not found' },
    { code: 'CONFLICT', message: 'Name already taken', details: { field: 'name' } },
    {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: [{ path: 'modIds.0', issue: 'too_small' }],
    },
  ])('accepts %j', (value) => {
    expect(ErrorResponse.safeParse(value).success).toBe(true);
  });

  it.each([
    { code: 'UNKNOWN_CODE', message: 'x' },
    { code: 'NOT_FOUND' },
    { message: 'x' },
    { code: 'NOT_FOUND', message: 42 },
    null,
  ])('rejects %j', (value) => {
    expect(ErrorResponse.safeParse(value).success).toBe(false);
  });
});

describe('ValidationIssue', () => {
  it('accepts a path and an issue kind', () => {
    expect(ValidationIssue.safeParse({ path: 'modIds.0', issue: 'too_small' }).success).toBe(true);
  });

  it('rejects an issue without a path', () => {
    expect(ValidationIssue.safeParse({ issue: 'too_small' }).success).toBe(false);
  });
});

describe('AccountLockedDetails', () => {
  it('accepts the end of the lock in ISO UTC', () => {
    expect(
      AccountLockedDetails.safeParse({ lockedUntil: '2026-12-07T17:35:00.000Z' }).success,
    ).toBe(true);
  });

  it.each([{}, { lockedUntil: '14:35' }, { lockedUntil: '2026-12-07T14:35:00-03:00' }])(
    'rejects %j',
    (value) => {
      expect(AccountLockedDetails.safeParse(value).success).toBe(false);
    },
  );
});

describe('BackupRunningDetails', () => {
  it('accepts the start of the backup in ISO UTC', () => {
    expect(BackupRunningDetails.safeParse({ since: '2026-12-08T06:00:00.000Z' }).success).toBe(
      true,
    );
  });

  it.each([{}, { since: '03:00' }, { since: '2026-12-08T06:00:00.000Z', extra: 1 }])(
    'rejects %j',
    (value) => {
      expect(BackupRunningDetails.safeParse(value).success).toBe(false);
    },
  );
});

describe('AutoShutdownInvalidDetails', () => {
  it('says which field is wrong and why, and nothing else', () => {
    expect(AutoShutdownInvalidDetails.parse({ field: 'minutes', reason: 'not_a_step' })).toEqual({
      field: 'minutes',
      reason: 'not_a_step',
    });
    expect(
      AutoShutdownInvalidDetails.safeParse({ field: 'minutes', reason: 'not_a_step', value: 12 })
        .success,
    ).toBe(false);
    expect(AutoShutdownInvalidDetails.safeParse({ field: 'delay', reason: 'empty' }).success).toBe(
      false,
    );
  });
});
