import { z } from 'zod';

export const AUTO_SHUTDOWN_MIN_MINUTES = 10;
export const AUTO_SHUTDOWN_MAX_MINUTES = 240;
export const AUTO_SHUTDOWN_STEP_MINUTES = 5;
export const AUTO_SHUTDOWN_DEFAULT_MINUTES = 30;
// How long before the daily backup the countdown stops starting a shutdown: the stop takes up to
// 2 minutes to save the world and must not overlap the backup.
export const AUTO_SHUTDOWN_LEAD_MINUTES = 15;

const IsoUtc = z.iso.datetime();

export const AutoShutdownMinutes = z
  .number()
  .int()
  .min(AUTO_SHUTDOWN_MIN_MINUTES)
  .max(AUTO_SHUTDOWN_MAX_MINUTES)
  .refine((minutes) => minutes % AUTO_SHUTDOWN_STEP_MINUTES === 0, {
    message: `minutes must be a multiple of ${AUTO_SHUTDOWN_STEP_MINUTES}`,
  });
export type AutoShutdownMinutes = z.infer<typeof AutoShutdownMinutes>;

export const AutoShutdownSettings = z.strictObject({
  enabled: z.boolean(),
  minutes: AutoShutdownMinutes,
});
export type AutoShutdownSettings = z.infer<typeof AutoShutdownSettings>;

// Why the countdown does not run although the function is on. Each one is a doubt: when in doubt
// the server is not shut down (DES-03).
export const AUTO_SHUTDOWN_SUSPEND_REASONS = [
  'players_unknown',
  'server_problem',
  'controller_unreachable',
  'writes_blocked',
  'operation_running',
  'backup_running',
  'backup_window',
] as const;

export const AutoShutdownSuspendReason = z.enum(AUTO_SHUTDOWN_SUSPEND_REASONS);
export type AutoShutdownSuspendReason = z.infer<typeof AutoShutdownSuspendReason>;

export const AutoShutdownStatus = z.discriminatedUnion('phase', [
  // The function is off.
  z.strictObject({ phase: z.literal('off') }),
  // On, but the server is not "Ligado": there is nothing to count.
  z.strictObject({ phase: z.literal('idle') }),
  // On and running, with players online.
  z.strictObject({ phase: z.literal('paused') }),
  z
    .strictObject({
      phase: z.literal('counting'),
      startedAt: IsoUtc,
      until: IsoUtc,
    })
    .refine(({ startedAt, until }) => Date.parse(until) > Date.parse(startedAt), {
      message: 'until must be after startedAt',
      path: ['until'],
    }),
  z.strictObject({
    phase: z.literal('suspended'),
    reason: AutoShutdownSuspendReason,
    since: IsoUtc,
  }),
]);
export type AutoShutdownStatus = z.infer<typeof AutoShutdownStatus>;

// The `details` of the Activity actions of the function (each one far below the 4 KB limit).
export const AutoShutdownChangedDetails = z.strictObject({
  enabled: z.boolean(),
  minutes: AutoShutdownMinutes,
  previousEnabled: z.boolean(),
  previousMinutes: AutoShutdownMinutes,
});
export type AutoShutdownChangedDetails = z.infer<typeof AutoShutdownChangedDetails>;

export const AutoShutdownSuspendedDetails = z.strictObject({ reason: AutoShutdownSuspendReason });
export type AutoShutdownSuspendedDetails = z.infer<typeof AutoShutdownSuspendedDetails>;

export const AutoShutdownResumedDetails = z.strictObject({ from: AutoShutdownSuspendReason });
export type AutoShutdownResumedDetails = z.infer<typeof AutoShutdownResumedDetails>;
