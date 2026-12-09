import { z } from 'zod';
import { ActivityAction, ActivityDetails } from '../domain/activity';
import { Author } from '../domain/author';

export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_PAGE_MAX = 100;

// GET /api/activity. `cursor` is the `nextCursor` of the previous page, opaque to the client.
export const ActivityQuery = z.strictObject({
  cursor: z.string().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_SIZE),
});
export type ActivityQuery = z.infer<typeof ActivityQuery>;

// A user that no longer exists: the screen says "Usuário removido".
export const UnknownAuthor = z.strictObject({
  kind: z.literal('unknown'),
  id: z.number().int().positive(),
});

export const ActivityAuthor = z.discriminatedUnion('kind', [...Author.options, UnknownAuthor]);
export type ActivityAuthor = z.infer<typeof ActivityAuthor>;

// There is no `ip` here, on purpose: it is kept for 90 days for whoever has the server, and it
// never leaves the database through the API. The strict object keeps it from slipping in.
export const ActivityItem = z.strictObject({
  id: z.number().int().positive(),
  at: z.iso.datetime(),
  author: ActivityAuthor,
  action: ActivityAction,
  details: ActivityDetails,
});
export type ActivityItem = z.infer<typeof ActivityItem>;

// Newest first. `nextCursor` is null on the last page.
export const ActivityPage = z.strictObject({
  items: z.array(ActivityItem),
  nextCursor: z.string().nullable(),
});
export type ActivityPage = z.infer<typeof ActivityPage>;
