import { z } from 'zod';
import { ServerOperation } from './api/server';
import { Author } from './domain/author';
import { SandboxKey, SandboxValue } from './domain/changes';
import { OnlinePlayers } from './domain/players';
import { SERVER_STATUSES } from './domain/server-status';

// Stable identifiers: the web app translates each one to pt-BR, so a code is never renamed.
// Later epics append their own (for example SERVER_BUSY).
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'PERMISSION_DENIED',
  'CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'WRITES_BLOCKED',
  'CONTROLLER_UNAVAILABLE',
  'INTERNAL_ERROR',
  'INVALID_CREDENTIALS',
  'INVALID_CODE',
  'TEMPORARY_PASSWORD_EXPIRED',
  'PASSWORD_REUSED',
  'INVALID_PASSWORD',
  'ACCOUNT_LOCKED',
  'SESSION_EXPIRED',
  'FIRST_ACCESS_REQUIRED',
  'CSRF_REJECTED',
  'BACKUP_RUNNING',
  'SERVER_BUSY',
  'INVALID_SERVER_STATE',
  'PLAYERS_ONLINE',
  'FILE_CHANGED',
  'FILE_WRITE_FAILED',
  'INI_UNREADABLE',
  'CHANGE_CONFLICT',
  'CHANGE_NOT_PENDING',
  'NOTHING_TO_UNDO',
  'PENDING_CHANGES_INVALID',
  'SERVER_INI_INVALID',
  'SERVER_NOT_STOPPED',
  'STEAM_UNAVAILABLE',
  'INSTALLED_MODS_UNAVAILABLE',
  'MOD_ALREADY_INSTALLED',
  'MISSING_DEPENDENCIES',
  'MOD_NOT_INSTALLED',
  'MOD_PROVIDES_MAP_IN_USE',
  'NO_RECENT_BACKUP',
  'MOD_HAS_PENDING_CHANGE',
  'WORKSHOP_ITEM_NOT_FOUND',
  'AUTO_SHUTDOWN_INVALID',
  'SETTING_UNKNOWN',
  'SETTING_READ_ONLY',
  'SETTING_VALUE_INVALID',
  'SANDBOX_VARS_INVALID',
  'LOG_STREAMS_LIMIT',
  'BACKUP_TOO_SOON',
  'BACKUP_ALREADY_REQUESTED',
] as const;

export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCode>;

// Only where the problem is and what kind it is, never the value received: the field may be a
// password.
export const ValidationIssue = z.object({
  path: z.string(),
  issue: z.string(),
});
export type ValidationIssue = z.infer<typeof ValidationIssue>;

// The `details` of ACCOUNT_LOCKED, so the interface can say until when.
export const AccountLockedDetails = z.strictObject({ lockedUntil: z.iso.datetime() });
export type AccountLockedDetails = z.infer<typeof AccountLockedDetails>;

// The `details` of BACKUP_RUNNING: since when the daily backup holds the lock.
export const BackupRunningDetails = z.strictObject({ since: z.iso.datetime() });
export type BackupRunningDetails = z.infer<typeof BackupRunningDetails>;

// The `details` of SERVER_BUSY: the operation that holds the only slot. It is null only in the
// instant between the slot being taken and its row being saved.
export const ServerBusyDetails = z.strictObject({ operation: ServerOperation.nullable() });
export type ServerBusyDetails = z.infer<typeof ServerBusyDetails>;

// The `details` of INVALID_SERVER_STATE: the state that does not allow what was asked.
export const InvalidServerStateDetails = z.strictObject({ status: z.enum(SERVER_STATUSES) });
export type InvalidServerStateDetails = z.infer<typeof InvalidServerStateDetails>;

// The `details` of PLAYERS_ONLINE: who is playing, or why the list is not known. The panel shows
// it in the confirmation and sends the request again with `confirmPlayersOnline: true`.
export const PlayersOnlineDetails = z.strictObject({ players: OnlinePlayers });
export type PlayersOnlineDetails = z.infer<typeof PlayersOnlineDetails>;

// The `details` of CHANGE_CONFLICT: who already has a pending change on the same target, and
// which one it is.
export const ChangeConflictDetails = z.strictObject({
  author: Author,
  changeId: z.number().int().positive(),
});
export type ChangeConflictDetails = z.infer<typeof ChangeConflictDetails>;

// The same error for the request of the Mundo, that asks for many options at once: all the
// conflicts, with the value the other person left, so the screen can ask about each one.
export const ChangeConflictBatchDetails = z.strictObject({
  conflicts: z
    .array(
      z.strictObject({
        key: SandboxKey,
        author: Author,
        changeId: z.number().int().positive(),
        value: SandboxValue,
      }),
    )
    .min(1),
});
export type ChangeConflictBatchDetails = z.infer<typeof ChangeConflictBatchDetails>;

// The `details` of SETTING_VALUE_INVALID: every option that does not fit, and in what way, so the
// screen marks them all at once. Never the value received.
export const SETTING_PROBLEM_REASONS = [
  'type',
  'min',
  'max',
  'choice',
  'decimals',
  'text',
] as const;
export const SettingProblem = z.strictObject({
  key: SandboxKey,
  reason: z.enum(SETTING_PROBLEM_REASONS),
});
export type SettingProblem = z.infer<typeof SettingProblem>;

export const SettingValueInvalidDetails = z.strictObject({
  problems: z.array(SettingProblem).min(1),
});
export type SettingValueInvalidDetails = z.infer<typeof SettingValueInvalidDetails>;

// The `details` of AUTO_SHUTDOWN_INVALID: which field of the body is wrong and why, so the card can
// say the allowed range. `body` is the body as a whole (empty, or a key that does not exist).
export const AUTO_SHUTDOWN_INVALID_FIELDS = ['enabled', 'minutes', 'body'] as const;
export const AUTO_SHUTDOWN_INVALID_REASONS = [
  'empty',
  'unknown_key',
  'wrong_type',
  'out_of_range',
  'not_a_step',
] as const;
export const AutoShutdownInvalidDetails = z.strictObject({
  field: z.enum(AUTO_SHUTDOWN_INVALID_FIELDS),
  reason: z.enum(AUTO_SHUTDOWN_INVALID_REASONS),
});
export type AutoShutdownInvalidDetails = z.infer<typeof AutoShutdownInvalidDetails>;

export const ErrorResponse = z.object({
  code: ErrorCode,
  // For whoever debugs; the interface translates the code instead of showing this.
  message: z.string(),
  details: z.unknown().optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;
