import { z } from 'zod';

export const BACKUP_RUNS_MAX = 60;

// Codes, never text: the Portuguese sentence for each one belongs to the screen.
export const BackupRunReason = z.enum([
  'lock_timeout',
  'db_copy_failed',
  'restic_failed',
  'restic_incomplete',
  'unknown',
  'interrupted',
  'invalid_result',
  'missed',
]);
export type BackupRunReason = z.infer<typeof BackupRunReason>;

export const BackupRunStatus = z.enum(['running', 'success', 'failure', 'missed']);
export type BackupRunStatus = z.infer<typeof BackupRunStatus>;

// One run of the backup. `startedAt` identifies it. For `missed` there was no run: `startedAt` is
// the hour the backup should have started and `finishedAt` is null.
export const BackupRun = z.strictObject({
  startedAt: z.iso.datetime(),
  status: BackupRunStatus,
  finishedAt: z.iso.datetime().nullable(),
  reason: BackupRunReason.nullable(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  origin: z.enum(['scheduled', 'manual']),
  // The retention already took the snapshot of this run away.
  removed: z.boolean(),
});
export type BackupRun = z.infer<typeof BackupRun>;

// A request for a backup that the server did not pick up yet; `expiresAt` is when it is given up.
export const PendingBackupRequest = z.strictObject({
  requestedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type PendingBackupRequest = z.infer<typeof PendingBackupRequest>;

// GET /api/backups: the last 30 days, newest first. All instants are UTC; the screen shows them in
// Brasilia time.
export const BackupsResponse = z.strictObject({
  runs: z.array(BackupRun).max(BACKUP_RUNS_MAX),
  serverNow: z.iso.datetime(),
  // false while the script does not write the history (older script, or the file is unreadable).
  historyAvailable: z.boolean(),
  request: PendingBackupRequest.nullable(),
  // When the minimum interval since the last request ends; null when it already ended.
  nextRequestAt: z.iso.datetime().nullable(),
});
export type BackupsResponse = z.infer<typeof BackupsResponse>;

// POST /api/backups takes no field: nothing the browser sends reaches the request that the server
// picks up.
export const BackupRequestBody = z.strictObject({});

// POST /api/backups ("Criar backup agora"): the request was left for the server to pick up. The
// backup itself shows up in GET /api/backups once the script starts it.
export const BackupRequestResponse = z.strictObject({
  requestedAt: z.iso.datetime(),
  state: z.enum(['requested']),
});
export type BackupRequestResponse = z.infer<typeof BackupRequestResponse>;
