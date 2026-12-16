import { z } from 'zod';
import { ServerProgress, ServerState } from './api/server';
import { MetricSample } from './api/metrics';
import { AlertsResponse } from './api/alerts';
import { AutoShutdownState } from './api/auto-shutdown';
import { OnlinePlayers } from './domain/players';
import { START_STEPS } from './domain/server-status';

// One stream for everything the dashboard shows live (ADR-0005). Each task that owns an event
// adds its schema to DzEvent; the wire format is `event: <type>` + `data: <JSON of data>`.
export const HeartbeatEvent = z.object({
  type: z.literal('heartbeat'),
  data: z.object({ at: z.iso.datetime() }),
});
export type HeartbeatEvent = z.infer<typeof HeartbeatEvent>;

// Only the id of the new record: the web app invalidates its Activity query and refetches, and
// the IP never travels on the stream.
export const ActivityEvent = z.object({
  type: z.literal('activity'),
  data: z.object({ id: z.number().int().positive() }),
});
export type ActivityEvent = z.infer<typeof ActivityEvent>;

// The whole state is small, so the web app writes it straight into its cache.
export const ServerStateEvent = z.object({
  type: z.literal('server.state'),
  data: ServerState,
});
export type ServerStateEvent = z.infer<typeof ServerStateEvent>;

// Apart from `server.state` because the percent of a download changes many times a minute.
export const ServerProgressEvent = z.object({
  type: z.literal('server.progress'),
  data: z.strictObject({ step: z.enum(START_STEPS), ...ServerProgress.shape }),
});
export type ServerProgressEvent = z.infer<typeof ServerProgressEvent>;

// Published only when the list, its certainty or its reason changes, not on every reading.
export const PlayersEvent = z.object({
  type: z.literal('players'),
  data: OnlinePlayers,
});
export type PlayersEvent = z.infer<typeof PlayersEvent>;

// One per sample of the collector (every 5 s): the web app writes it into its cache.
export const MetricsSampleEvent = z.object({
  type: z.literal('metrics.sample'),
  data: MetricSample,
});
export type MetricsSampleEvent = z.infer<typeof MetricsSampleEvent>;

// Only the count: the screen asks again for the list (the changes carry no file content).
export const ChangesEvent = z.object({
  type: z.literal('changes'),
  data: z.strictObject({ pendingCount: z.number().int().nonnegative() }),
});
export type ChangesEvent = z.infer<typeof ChangesEvent>;

// A start was checked against what the log showed: the installed list is read again, and
// `newlyFailed` holds the Mod IDs installed since the last check that did not load.
export const ModsStatusEvent = z.object({
  type: z.literal('mods.status'),
  data: z.strictObject({
    checkedAt: z.iso.datetime(),
    newlyFailed: z.array(z.string()),
  }),
});
export type ModsStatusEvent = z.infer<typeof ModsStatusEvent>;

// The whole list, in the order of GET /api/alerts: it is short, and the web app writes it straight
// into its cache. Published only when the list changes.
export const AlertsEvent = z.object({
  type: z.literal('alerts'),
  data: AlertsResponse,
});
export type AlertsEvent = z.infer<typeof AlertsEvent>;

// The whole state, including the server clock: the card needs both to count down.
export const AutoShutdownEvent = z.object({
  type: z.literal('autoshutdown'),
  data: AutoShutdownState,
});
export type AutoShutdownEvent = z.infer<typeof AutoShutdownEvent>;

export const DzEvent = z.discriminatedUnion('type', [
  HeartbeatEvent,
  ActivityEvent,
  ServerStateEvent,
  ServerProgressEvent,
  PlayersEvent,
  MetricsSampleEvent,
  ChangesEvent,
  ModsStatusEvent,
  AlertsEvent,
  AutoShutdownEvent,
]);
export type DzEvent = z.infer<typeof DzEvent>;

export type DzEventType = DzEvent['type'];
