import { z } from 'zod';

// One stream for everything the dashboard shows live (ADR-0005). Each task that owns an event
// adds its schema to DzEvent; the wire format is `event: <type>` + `data: <JSON of data>`.
export const HeartbeatEvent = z.object({
  type: z.literal('heartbeat'),
  data: z.object({ at: z.iso.datetime() }),
});
export type HeartbeatEvent = z.infer<typeof HeartbeatEvent>;

export const DzEvent = z.discriminatedUnion('type', [HeartbeatEvent]);
export type DzEvent = z.infer<typeof DzEvent>;

export type DzEventType = DzEvent['type'];
