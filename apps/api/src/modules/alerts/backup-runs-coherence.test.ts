import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  computeBackupStatus,
  createBackupRunsService,
  parseResultFile,
  type BackupStatus,
} from '../backup';
import { createFakeClock } from '../../platform/clock';
import { computeAlerts } from './compute';

const FIXTURES = new URL('../../../test/fixtures/backup/', import.meta.url);

// One sample of the result file per way a backup can end, and the hour the API reads it.
const CASES = [
  { file: 'success.json', now: '2026-01-02T12:00:00Z' },
  { file: 'running.json', now: '2026-01-04T06:10:00Z', locked: true },
  { file: 'failure-lock_timeout.json', now: '2026-01-03T12:00:00Z' },
  { file: 'failure-db_copy_failed.json', now: '2026-01-03T12:00:00Z' },
  { file: 'failure-restic_failed.json', now: '2026-01-03T12:00:00Z' },
  { file: 'failure-restic_incomplete.json', now: '2026-01-03T12:00:00Z' },
  { file: 'failure-unknown.json', now: '2026-01-03T12:00:00Z' },
  { file: 'never-succeeded.json', now: '2026-01-03T12:00:00Z' },
  { file: 'success.json', now: '2026-01-05T12:00:00Z' },
  { file: 'running.json', now: '2026-01-04T09:00:00Z' },
] as const;

async function listFor({ file, now, ...rest }: (typeof CASES)[number]) {
  const parsed = parseResultFile(readFileSync(new URL(file, FIXTURES), 'utf8'));
  if (!parsed.ok) throw new Error(`${file} is not a valid sample`);
  const date = new Date(now);
  const status: BackupStatus = computeBackupStatus({
    read: { kind: 'file', file: parsed.file },
    lockHeldByBackup: 'locked' in rest,
    now: date,
  });
  const { runs } = await createBackupRunsService({
    history: { read: () => Promise.resolve({ kind: 'missing' }) },
    backup: { getStatus: () => Promise.resolve(status) },
    requests: {
      overview: () =>
        Promise.resolve({ request: null, nextRequestAt: null, manualStartedAt: null }),
    },
    clock: createFakeClock(date),
  }).list();
  const alert = computeAlerts({
    backup: status,
    changes: null,
    externalStart: false,
    acks: new Set(),
    gameUpdate: null,
  }).find((item) => item.kind === 'backup.failed' || item.kind === 'backup.running');
  return { runs, alert };
}

describe('the list of the backups and the alert of the Painel', () => {
  it.each(CASES)('tell the same story for $file at $now', async (sample) => {
    const { runs, alert } = await listFor(sample);

    const top = runs[0];
    if (!alert) {
      expect(top?.status).toBe('success');
      return;
    }
    if (alert.kind === 'backup.running') {
      expect(runs.some((run) => run.status === 'running')).toBe(true);
      return;
    }
    expect(alert.kind).toBe('backup.failed');
    if (alert.kind !== 'backup.failed') return;
    expect(top?.status === 'failure' || top?.status === 'missed').toBe(true);
    expect(top?.reason).toBe(alert.data.reason);
  });
});
