import { z } from 'zod';

// Logical names only: a full path from the host never leaves the API.
export const SELF_CHECK_DIRS = ['server', 'logs', 'workshop', 'steamapps', 'run'] as const;

// Stable identifiers: the web app translates each one to pt-BR, so a reason is never renamed.
export const SELF_CHECK_REASONS = [
  'MISSING_DIR',
  'NOT_READABLE',
  'NOT_WRITABLE',
  'RENAME_FAILED',
  'OWNER_MISMATCH',
  'INI_NOT_FOUND',
  'TIMEOUT',
] as const;

export const SelfCheckDir = z.enum(SELF_CHECK_DIRS);
export type SelfCheckDir = z.infer<typeof SelfCheckDir>;

export const SelfCheckReason = z.enum(SELF_CHECK_REASONS);
export type SelfCheckReason = z.infer<typeof SelfCheckReason>;

export const SelfCheckFailure = z.object({
  dir: SelfCheckDir,
  reason: SelfCheckReason,
});
export type SelfCheckFailure = z.infer<typeof SelfCheckFailure>;

export const SelfCheckResult = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), failures: z.array(SelfCheckFailure).min(1) }),
]);
export type SelfCheckResult = z.infer<typeof SelfCheckResult>;
