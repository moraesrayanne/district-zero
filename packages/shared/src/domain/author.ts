import { z } from 'zod';

// Who did something: a person, or the system itself (supervisor, scheduler, admin CLI). The
// database keeps only the user id; the name is resolved when the activity is read.
export const Author = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('user'),
    id: z.number().int().positive(),
    name: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal('system') }),
]);
export type Author = z.infer<typeof Author>;
