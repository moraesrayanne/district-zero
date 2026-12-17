import { z } from 'zod';
import { FILE_FAILURE_REASONS } from './result-file';

const instant = z.iso.datetime().transform((value) => new Date(value));

// One line of run/backup-history.jsonl, as in docs/runbook/backup-integration.md. A field the
// script may add later is ignored; only a different `version` or a missing field refuses the line.
const HistoryLine = z
  .object({
    version: z.literal(1),
    status: z.enum(['success', 'failure']),
    startedAt: instant,
    finishedAt: instant,
    // A reason this version does not know is kept as `unknown`: the run still failed.
    reason: z.enum(FILE_FAILURE_REASONS).catch('unknown').optional(),
    exitCode: z.number().int().optional(),
    snapshotId: z
      .string()
      .regex(/^[0-9a-f]{1,64}$/)
      .optional(),
    sizeBytes: z.number().int().nonnegative().safe().optional(),
    origin: z.enum(['scheduled', 'manual']).catch('scheduled'),
    removed: z.boolean().catch(false),
  })
  .refine((line) => line.finishedAt.getTime() >= line.startedAt.getTime(), {
    path: ['finishedAt'],
    message: 'a run cannot finish before it starts',
  });

export type HistoryRun = z.infer<typeof HistoryLine>;

export interface ParsedHistory {
  // Newest first, one per `startedAt`.
  runs: HistoryRun[];
  // How many lines were refused. Never their content.
  ignored: number;
}

export interface ParseHistoryOptions {
  // Lines that started further ahead than this are refused (the clock of the VPS may be wrong).
  latestStart?: Date;
}

// The file the script writes is one JSON per line, and the last line may be cut when the script
// stops in the middle of a write: that one is dropped without counting, the rest still count.
export function parseHistoryFile(text: string, options: ParseHistoryOptions = {}): ParsedHistory {
  const pieces = text.split('\n');
  const byStart = new Map<number, HistoryRun>();
  let ignored = 0;

  for (const [index, raw] of pieces.entries()) {
    const line = raw.trim();
    if (line === '') continue;
    const isCut = index === pieces.length - 1;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      if (!isCut) ignored += 1;
      continue;
    }
    const parsed = HistoryLine.safeParse(json);
    const tooNew =
      parsed.success &&
      options.latestStart !== undefined &&
      parsed.data.startedAt.getTime() > options.latestStart.getTime();
    if (!parsed.success || tooNew) {
      ignored += 1;
      continue;
    }
    byStart.set(parsed.data.startedAt.getTime(), parsed.data);
  }

  const runs = [...byStart.values()].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  return { runs, ignored };
}
