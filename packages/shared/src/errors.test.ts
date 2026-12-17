import { describe, expect, it } from 'vitest';

import {
  AccountLockedDetails,
  AutoShutdownInvalidDetails,
  BackupRunningDetails,
  ChangeConflictBatchDetails,
  ERROR_CODES,
  ErrorCode,
  ErrorResponse,
  SettingValueInvalidDetails,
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

describe('the errors of the Mundo', () => {
  it.each([
    'SETTING_UNKNOWN',
    'SETTING_READ_ONLY',
    'SETTING_VALUE_INVALID',
    'SANDBOX_VARS_INVALID',
    'LOG_STREAMS_LIMIT',
    'BACKUP_TOO_SOON',
    'BACKUP_ALREADY_REQUESTED',
  ])('has %s', (code) => {
    expect(ErrorCode.safeParse(code).success).toBe(true);
  });
});

describe('SettingValueInvalidDetails', () => {
  it('lists every option that does not fit, with the reason and never the value', () => {
    const details = {
      problems: [
        { key: 'ZombieConfig.PopulationMultiplier', reason: 'max' },
        { key: 'Zombies', reason: 'choice' },
      ],
    };

    expect(SettingValueInvalidDetails.parse(details)).toEqual(details);
    expect(
      SettingValueInvalidDetails.safeParse({
        problems: [{ key: 'Zombies', reason: 'choice', value: 9 }],
      }).success,
    ).toBe(false);
  });

  it.each(['type', 'min', 'max', 'choice', 'decimals', 'text'])('knows the reason %s', (reason) => {
    expect(SettingValueInvalidDetails.safeParse({ problems: [{ key: 'A', reason }] }).success).toBe(
      true,
    );
  });

  it.each([{}, { problems: [] }, { problems: [{ key: 'A', reason: 'other' }] }])(
    'rejects %j',
    (value) => {
      expect(SettingValueInvalidDetails.safeParse(value).success).toBe(false);
    },
  );
});

describe('ChangeConflictBatchDetails', () => {
  it('lists each option with who has a pending change on it and the value they left', () => {
    const details = {
      conflicts: [
        { key: 'Zombies', author: { kind: 'user', id: 2, name: 'Bia' }, changeId: 7, value: 2 },
      ],
    };

    expect(ChangeConflictBatchDetails.parse(details)).toEqual(details);
    expect(ChangeConflictBatchDetails.safeParse({ conflicts: [] }).success).toBe(false);
  });
});
