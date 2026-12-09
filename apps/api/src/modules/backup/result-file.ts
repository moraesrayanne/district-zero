import { z } from 'zod';

export const FILE_FAILURE_REASONS = [
  'lock_timeout',
  'db_copy_failed',
  'restic_failed',
  'restic_incomplete',
  'unknown',
] as const;

const instant = z.iso.datetime().transform((value) => new Date(value));

// The contract of docs/runbook/backup-integration.md. Fields the script may add later are ignored,
// not refused: only a different `version` or a missing field makes the file invalid.
export const ResultFile = z
  .object({
    version: z.literal(1),
    status: z.enum(['running', 'success', 'failure']),
    startedAt: instant,
    finishedAt: instant.optional(),
    // A reason this version does not know is kept as `unknown`: the run still failed.
    reason: z.enum(FILE_FAILURE_REASONS).catch('unknown').optional(),
    exitCode: z.number().int().optional(),
    snapshotId: z
      .string()
      .regex(/^[0-9a-f]{1,64}$/)
      .optional(),
    lastSuccessAt: instant.nullable(),
  })
  .refine((file) => file.status === 'running' || file.finishedAt !== undefined, {
    path: ['finishedAt'],
    message: 'a finished run needs finishedAt',
  });
export type ResultFile = z.infer<typeof ResultFile>;

export type ParsedResult =
  | { ok: true; file: ResultFile }
  // `problems` are paths and messages of the validation, never the content of the file.
  | { ok: false; problems: string[] };

export function parseResultFile(text: string): ParsedResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: ['the file is not valid JSON'] };
  }
  const parsed = ResultFile.safeParse(json);
  if (parsed.success) return { ok: true, file: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    ),
  };
}
