import { z } from 'zod';

// Stable identifiers: the web app translates each one to pt-BR, so a code is never renamed.
// Later epics append their own (for example SERVER_BUSY).
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'UNAUTHORIZED',
  'FORBIDDEN',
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

export const ErrorResponse = z.object({
  code: ErrorCode,
  // For whoever debugs; the interface translates the code instead of showing this.
  message: z.string(),
  details: z.unknown().optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;
