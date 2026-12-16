import { describe, expect, it } from 'vitest';
import {
  AUTO_SHUTDOWN_DEFAULT_MINUTES,
  AUTO_SHUTDOWN_MAX_MINUTES,
  AUTO_SHUTDOWN_MIN_MINUTES,
  AUTO_SHUTDOWN_STEP_MINUTES,
  AUTO_SHUTDOWN_SUSPEND_REASONS,
  AutoShutdownChangedDetails,
  AutoShutdownResumedDetails,
  AutoShutdownSettings,
  AutoShutdownStatus,
  AutoShutdownSuspendedDetails,
} from './auto-shutdown';

describe('the limits of the time', () => {
  it('keep the default inside the range and on a step', () => {
    expect(
      AutoShutdownSettings.safeParse({ enabled: true, minutes: AUTO_SHUTDOWN_DEFAULT_MINUTES })
        .success,
    ).toBe(true);
    expect(AUTO_SHUTDOWN_MIN_MINUTES % AUTO_SHUTDOWN_STEP_MINUTES).toBe(0);
    expect(AUTO_SHUTDOWN_MAX_MINUTES % AUTO_SHUTDOWN_STEP_MINUTES).toBe(0);
  });
});

describe('AutoShutdownSettings', () => {
  it.each([10, 30, 45, 240])('accepts %d minutes', (minutes) => {
    expect(AutoShutdownSettings.parse({ enabled: true, minutes })).toEqual({
      enabled: true,
      minutes,
    });
  });

  it.each([5, 0, -5, 12, 250, 1000, 30.5, 10.5, '30', null, Number.NaN])(
    'rejects %j minutes',
    (minutes) => {
      expect(AutoShutdownSettings.safeParse({ enabled: true, minutes }).success).toBe(false);
    },
  );

  it('rejects a missing field and a field beyond the contract', () => {
    expect(AutoShutdownSettings.safeParse({ enabled: true }).success).toBe(false);
    expect(AutoShutdownSettings.safeParse({ minutes: 30 }).success).toBe(false);
    expect(AutoShutdownSettings.safeParse({ enabled: true, minutes: 30, extra: 1 }).success).toBe(
      false,
    );
  });
});

describe('AutoShutdownStatus', () => {
  const startedAt = '2026-12-16T12:00:00.000Z';
  const until = '2026-12-16T12:30:00.000Z';

  it.each([
    { phase: 'off' },
    { phase: 'idle' },
    { phase: 'paused' },
    { phase: 'counting', startedAt, until },
    { phase: 'suspended', reason: 'players_unknown', since: startedAt },
  ])('accepts %j', (status) => {
    expect(AutoShutdownStatus.parse(status)).toEqual(status);
  });

  it.each(AUTO_SHUTDOWN_SUSPEND_REASONS)('accepts the reason %s', (reason) => {
    expect(
      AutoShutdownStatus.safeParse({ phase: 'suspended', reason, since: startedAt }).success,
    ).toBe(true);
  });

  it.each([
    ['off with the fields of counting', { phase: 'off', startedAt, until }],
    ['idle with a reason', { phase: 'idle', reason: 'backup_running' }],
    ['paused with a date', { phase: 'paused', since: startedAt }],
    ['counting without until', { phase: 'counting', startedAt }],
    ['counting with a reason', { phase: 'counting', startedAt, until, reason: 'backup_window' }],
    [
      'counting that ends before it starts',
      { phase: 'counting', startedAt: until, until: startedAt },
    ],
    ['counting that ends when it starts', { phase: 'counting', startedAt, until: startedAt }],
    ['suspended without a reason', { phase: 'suspended', since: startedAt }],
    ['suspended with an unknown reason', { phase: 'suspended', reason: 'other', since: startedAt }],
    [
      'suspended with a date that is not UTC',
      { phase: 'suspended', reason: 'backup_window', since: '2026-12-16T12:00:00+02:00' },
    ],
    ['an unknown phase', { phase: 'sleeping' }],
  ])('rejects %s', (_name, status) => {
    expect(AutoShutdownStatus.safeParse(status).success).toBe(false);
  });
});

describe('the details of the Activity actions', () => {
  it('keeps what changed and what it was before', () => {
    const details = { enabled: false, minutes: 45, previousEnabled: true, previousMinutes: 30 };

    expect(AutoShutdownChangedDetails.parse(details)).toEqual(details);
  });

  it('keeps only a reason of the list', () => {
    expect(AutoShutdownSuspendedDetails.parse({ reason: 'backup_window' })).toEqual({
      reason: 'backup_window',
    });
    expect(AutoShutdownResumedDetails.parse({ from: 'server_problem' })).toEqual({
      from: 'server_problem',
    });
    expect(AutoShutdownSuspendedDetails.safeParse({ reason: 'other' }).success).toBe(false);
    expect(AutoShutdownResumedDetails.safeParse({ from: 'backup_running', extra: 1 }).success).toBe(
      false,
    );
  });
});
