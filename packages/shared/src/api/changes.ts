import { z } from 'zod';
import { Author } from '../domain/author';
import {
  APPLIED_KEY_FILES,
  APPLIED_KEY_NAMES,
  ChangeIntent,
  ChangeWarning,
} from '../domain/changes';
import { withPasswordConfirmation } from './account';

// The routes are built by #87 (list, discard) and #88 (undo); the endpoints of the mods answer
// with SubmitResult. Routes without a body or that answer 204 have no schema to export.

// A change waiting for the next cycle of the server.
export const PendingChange = z.strictObject({
  id: z.number().int().positive(),
  intent: ChangeIntent,
  author: Author,
  createdAt: z.iso.datetime(),
});
export type PendingChange = z.infer<typeof PendingChange>;

// GET /api/changes
export const PendingChangesResponse = z.strictObject({ pending: z.array(PendingChange) });
export type PendingChangesResponse = z.infer<typeof PendingChangesResponse>;

// POST /api/changes/discard-all
export const DiscardAllResponse = z.strictObject({ discarded: z.number().int().nonnegative() });
export type DiscardAllResponse = z.infer<typeof DiscardAllResponse>;

// A change of the last cycle, that undoing would take back.
export const AppliedChange = z.strictObject({
  id: z.number().int().positive(),
  intent: ChangeIntent,
  author: Author,
  appliedAt: z.iso.datetime(),
});
export type AppliedChange = z.infer<typeof AppliedChange>;

// GET /api/changes/undo: what undoing would do, and how many pending changes it would put aside.
export const UndoPreviewResponse = z.strictObject({
  available: z.boolean(),
  keys: z.array(
    z.strictObject({ file: z.enum(APPLIED_KEY_FILES), key: z.enum(APPLIED_KEY_NAMES) }),
  ),
  changes: z.array(AppliedChange),
  pendingCount: z.number().int().nonnegative(),
});
export type UndoPreviewResponse = z.infer<typeof UndoPreviewResponse>;

// POST /api/changes/undo
export const UndoBody = withPasswordConfirmation(z.strictObject({}));
export type UndoBody = z.infer<typeof UndoBody>;

export const UndoResponse = z.strictObject({ operationId: z.number().int().positive() });
export type UndoResponse = z.infer<typeof UndoResponse>;

// What the endpoints of the mods answer: written now (the server was off) or waiting.
// `discarded`: it took back a pending change of the same person instead of adding one (a removal
// of what an install of theirs was still waiting to put there); `changeId` is the discarded one.
export const SubmitResult = z.strictObject({
  result: z.enum(['applied', 'pending', 'discarded']),
  changeId: z.number().int().positive(),
  warnings: z.array(ChangeWarning),
  // When the copy of the file that came before the write was made (only for `applied`).
  copyCreatedAt: z.iso.datetime().optional(),
});
export type SubmitResult = z.infer<typeof SubmitResult>;
