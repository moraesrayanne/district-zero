import { describe, expect, it } from 'vitest';
import { lastClosedWindow } from './brasilia-time';
import { type ResultFile } from './result-file';
import { computeBackupStatus, type ResultRead } from './status';

const at = (iso: string) => new Date(iso);
// Brasilia is UTC-3: 03:00 there is 06:00Z, and the tolerance ends at 08:00Z.

function file(overrides: Partial<ResultFile>): ResultRead {
  return {
    kind: 'file',
    file: {
      version: 1,
      status: 'success',
      startedAt: at('2026-01-03T06:00:01Z'),
      finishedAt: at('2026-01-03T06:03:40Z'),
      lastSuccessAt: at('2026-01-03T06:03:40Z'),
      ...overrides,
    },
  };
}
const compute = (read: ResultRead, now: string, lockHeldByBackup = false) =>
  computeBackupStatus({ read, lockHeldByBackup, now: at(now) });

describe('computeBackupStatus', () => {
  it('is ok after a success', () => {
    expect(compute(file({}), '2026-01-03T12:00:00Z')).toMatchObject({
      state: 'ok',
      reason: null,
      occurrenceKey: 'run:2026-01-03T06:00:01.000Z',
      lastSuccessAt: at('2026-01-03T06:03:40Z'),
      lastRun: { status: 'success' },
    });
  });

  it('is failed with the reason of the file after a failure', () => {
    const read = file({
      status: 'failure',
      reason: 'restic_failed',
      finishedAt: at('2026-01-03T06:00:09Z'),
      lastSuccessAt: at('2026-01-02T06:03:40Z'),
    });

    expect(compute(read, '2026-01-03T12:00:00Z')).toMatchObject({
      state: 'failed',
      reason: 'restic_failed',
      occurrenceKey: 'run:2026-01-03T06:00:01.000Z',
      lastSuccessAt: at('2026-01-02T06:03:40Z'),
    });
  });

  it('says unknown when the reason is missing from a failure', () => {
    const read = file({ status: 'failure', finishedAt: at('2026-01-03T06:00:09Z') });

    expect(compute(read, '2026-01-03T12:00:00Z')).toMatchObject({
      state: 'failed',
      reason: 'unknown',
    });
  });

  it('is running while the lock is with the backup, whatever the file says', () => {
    expect(
      compute(file({ status: 'running', finishedAt: undefined }), '2026-01-03T06:20:00Z', true),
    ).toMatchObject({
      state: 'running',
      occurrenceKey: 'run:2026-01-03T06:00:01.000Z',
    });
  });

  it('is running, never missed, when the API starts at 05:30 with the backup under way', () => {
    const old = file({ startedAt: at('2026-01-02T06:00:01Z') });

    expect(compute(old, '2026-01-03T08:30:00Z', true).state).toBe('running');
  });

  it('stays running while the script waits for the lock (inside the grace)', () => {
    const read = file({ status: 'running', finishedAt: undefined });

    expect(compute(read, '2026-01-03T06:30:00Z')).toMatchObject({ state: 'running', reason: null });
  });

  it('is failed as interrupted when the file says running and the lock is not the backup`s', () => {
    const read = file({ status: 'running', finishedAt: undefined });

    expect(compute(read, '2026-01-03T07:00:00Z')).toMatchObject({
      state: 'failed',
      reason: 'interrupted',
      occurrenceKey: 'run:2026-01-03T06:00:01.000Z',
    });
  });

  it('is missed at 05:01 when no run started after 03:00 of today', () => {
    const read = file({
      startedAt: at('2026-01-02T06:00:01Z'),
      finishedAt: at('2026-01-02T06:03:40Z'),
    });

    expect(compute(read, '2026-01-03T08:01:00Z')).toMatchObject({
      state: 'missed',
      reason: 'missed',
      occurrenceKey: 'missed:2026-01-03',
    });
  });

  it('is still ok at 04:59, inside the tolerance', () => {
    const read = file({
      startedAt: at('2026-01-02T06:00:01Z'),
      finishedAt: at('2026-01-02T06:03:40Z'),
    });

    expect(compute(read, '2026-01-03T07:59:00Z').state).toBe('ok');
  });

  it('keeps the yesterday window missed after 03:00, until today closes', () => {
    const read = file({
      startedAt: at('2026-01-01T06:00:01Z'),
      finishedAt: at('2026-01-01T06:03:40Z'),
    });

    expect(compute(read, '2026-01-03T06:30:00Z')).toMatchObject({
      state: 'missed',
      occurrenceKey: 'missed:2026-01-02',
    });
  });

  it('a run that started after 03:00 of today is not missed, even if it failed', () => {
    const read = file({
      status: 'failure',
      reason: 'lock_timeout',
      finishedAt: at('2026-01-03T06:30:02Z'),
    });

    expect(compute(read, '2026-01-03T09:00:00Z')).toMatchObject({
      state: 'failed',
      reason: 'lock_timeout',
    });
  });

  it('a failure of yesterday followed by a missed window today is missed', () => {
    const read = file({
      status: 'failure',
      reason: 'restic_failed',
      startedAt: at('2026-01-02T06:00:01Z'),
      finishedAt: at('2026-01-02T06:00:09Z'),
    });

    expect(compute(read, '2026-01-03T09:00:00Z')).toMatchObject({
      state: 'missed',
      lastRun: { status: 'failure', reason: 'restic_failed' },
    });
  });

  it('is ok again after a failure followed by a success the next day', () => {
    expect(
      compute(
        file({
          startedAt: at('2026-01-04T06:00:01Z'),
          finishedAt: at('2026-01-04T06:03:40Z'),
          lastSuccessAt: at('2026-01-04T06:03:40Z'),
        }),
        '2026-01-04T12:00:00Z',
      ).state,
    ).toBe('ok');
  });

  it('is unknown without a file', () => {
    expect(compute({ kind: 'missing' }, '2026-01-03T12:00:00Z')).toMatchObject({
      state: 'unknown',
      occurrenceKey: null,
      lastSuccessAt: null,
    });
  });

  it('is failed as invalid_result for a file that was refused, with the date of the file as key', () => {
    expect(
      compute({ kind: 'invalid', modifiedAt: at('2026-01-03T06:00:00Z') }, '2026-01-03T12:00:00Z'),
    ).toMatchObject({
      state: 'failed',
      reason: 'invalid_result',
      occurrenceKey: 'invalid:2026-01-03T06:00:00.000Z',
    });
  });

  it('takes the later of lastSuccessAt and the finish of a success', () => {
    const read = file({ lastSuccessAt: at('2026-01-02T06:03:40Z') });

    expect(compute(read, '2026-01-03T12:00:00Z').lastSuccessAt).toEqual(at('2026-01-03T06:03:40Z'));
  });
});

describe('lastClosedWindow', () => {
  it.each([
    ['2026-01-03T07:59:59Z', '2026-01-02', '2026-01-02T06:00:00.000Z'],
    ['2026-01-03T08:00:00Z', '2026-01-03', '2026-01-03T06:00:00.000Z'],
    // 02:30 UTC of the 4th is 23:30 of the 3rd in Brasilia: it is still the window of the 3rd.
    ['2026-01-04T02:30:00Z', '2026-01-03', '2026-01-03T06:00:00.000Z'],
    // 01:00 in Brasilia of the 4th is before the tolerance of that day: the 3rd still counts.
    ['2026-01-04T04:00:00Z', '2026-01-03', '2026-01-03T06:00:00.000Z'],
    ['2026-03-01T12:00:00Z', '2026-03-01', '2026-03-01T06:00:00.000Z'],
  ])('at %s the window is %s', (now, date, start) => {
    const window = lastClosedWindow(at(now));

    expect(window.date).toBe(date);
    expect(window.start.toISOString()).toBe(start);
  });
});
