import type { DzEvent, DzEventType } from '@dz/shared/events';
import type { QueryClient } from '@tanstack/react-query';

import { invalidateActivity } from '@/features/activity';
import { applyAlerts } from '@/features/alerts';
import { invalidateBackups } from '@/features/backups';
import { invalidateChanges } from '@/features/changes';
import { applyModsStatus, invalidateInstalledMods } from '@/features/mods';
import { invalidateWorld } from '@/features/world';
import {
  applyAutoShutdown,
  applyMetricsSample,
  applyPlayers,
  applyServerProgress,
  applyServerState,
} from '@/features/dashboard';

type EventData<K extends DzEventType> = Extract<DzEvent, { type: K }>['data'];

// One entry per event of the union: a new event in @dz/shared without one here fails the typecheck.
export type ServerEventHandlers = {
  [K in DzEventType]: (data: EventData<K>, queryClient: QueryClient) => void;
};

export const serverEventHandlers: ServerEventHandlers = {
  // Nothing to update: the stream marks the connection alive on any message.
  heartbeat: () => undefined,
  // Only says that something was recorded: the timeline and the shortcut read it again.
  activity: (_data, queryClient) => {
    invalidateActivity(queryClient);
  },
  // The Painel keeps the server state in the query cache; in the sample mode no stream is open.
  'server.state': applyServerState,
  'server.progress': applyServerProgress,
  players: applyPlayers,
  'metrics.sample': applyMetricsSample,
  // Only the count changed: the list of pending changes is read again, and so is the list of mods,
  // where each one says whether a change of it is waiting; so are the options of the Mundo.
  changes: (_data, queryClient) => {
    void invalidateChanges(queryClient);
    void invalidateInstalledMods(queryClient);
    void invalidateWorld(queryClient);
  },
  // A start was checked: the installed list shows the new situation of each mod.
  'mods.status': applyModsStatus,
  // The whole list of the alerts of the Painel, ready to be shown.
  // The backup changes state through the same event, so its list is read again too.
  alerts: (data, queryClient) => {
    applyAlerts(data, queryClient);
    void invalidateBackups(queryClient);
  },
  // The whole state of the automatic shutdown, for the card of the Painel.
  autoshutdown: applyAutoShutdown,
};

export function handleServerEvent(
  event: DzEvent,
  queryClient: QueryClient,
  handlers: ServerEventHandlers = serverEventHandlers,
) {
  // TypeScript cannot correlate event.type with event.data across the union.
  const handle = handlers[event.type] as (data: unknown, queryClient: QueryClient) => void;
  handle(event.data, queryClient);
}
