import { z } from 'zod';
import { ChangeWarning, SandboxKey, SandboxValue } from '../domain/changes';
import { WorldCategory } from '../domain/world';

// GET /api/world
export const WorldResponse = z.strictObject({ categories: z.array(WorldCategory) });
export type WorldResponse = z.infer<typeof WorldResponse>;

export const WORLD_CHANGES_MAX = 400;

// One option and the value the person chose.
export const WorldChange = z.strictObject({ key: SandboxKey, value: SandboxValue });
export type WorldChange = z.infer<typeof WorldChange>;

// POST /api/world/changes: from one to 400 options, none twice. `replace` lists the keys whose
// pending change of someone else the person decided to take the place of.
export const WorldChangesBody = z
  .strictObject({
    changes: z.array(WorldChange).min(1).max(WORLD_CHANGES_MAX),
    replace: z.array(SandboxKey).max(WORLD_CHANGES_MAX).optional(),
  })
  .superRefine((body, context) => {
    const seen = new Set<string>();
    body.changes.forEach((change, index) => {
      if (seen.has(change.key)) {
        context.addIssue({
          code: 'custom',
          path: ['changes', index, 'key'],
          message: 'the same key twice',
        });
      }
      seen.add(change.key);
    });
  });
export type WorldChangesBody = z.infer<typeof WorldChangesBody>;

// `applied`: written now (the server was off); `pending`: waiting for the next cycle.
// `derived`: the keys the catalog set on its own because of the ones asked (Zombies and the
// population multiplier); they are in `changeIds` too.
export const WorldChangesResponse = z.strictObject({
  result: z.enum(['applied', 'pending']),
  changeIds: z.array(z.number().int().positive()),
  derived: z.array(SandboxKey),
  warnings: z.array(ChangeWarning),
  // When the copy of the file that came before the write was made (only for `applied`).
  copyCreatedAt: z.iso.datetime().optional(),
});
export type WorldChangesResponse = z.infer<typeof WorldChangesResponse>;
