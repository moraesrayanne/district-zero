import { z } from 'zod';
import {
  AutoShutdownMinutes,
  AutoShutdownSettings,
  AutoShutdownStatus,
} from '../domain/auto-shutdown';

// The server sends no "minutes left", only `until` and `serverNow`: the web app counts down from
// the server clock, not from its own.
export const AutoShutdownState = z.strictObject({
  settings: AutoShutdownSettings,
  status: AutoShutdownStatus,
  // When the last shutdown by inactivity happened; null if none.
  lastIdleStopAt: z.iso.datetime().nullable(),
  serverNow: z.iso.datetime(),
});
export type AutoShutdownState = z.infer<typeof AutoShutdownState>;

// Response of GET and PUT /api/auto-shutdown, and data of the `autoshutdown` event.
export const AutoShutdownResponse = AutoShutdownState;
export type AutoShutdownResponse = AutoShutdownState;

// Body of PUT /api/auto-shutdown: at least one of the two fields.
export const AutoShutdownBody = z
  .strictObject({
    enabled: z.boolean().optional(),
    minutes: AutoShutdownMinutes.optional(),
  })
  .refine((body) => body.enabled !== undefined || body.minutes !== undefined, {
    message: 'at least one of enabled or minutes is required',
  });
export type AutoShutdownBody = z.infer<typeof AutoShutdownBody>;
