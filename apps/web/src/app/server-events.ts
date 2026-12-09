import type { DzEvent, DzEventType } from '@dz/shared/events';
import type { QueryClient } from '@tanstack/react-query';

import { applyPlayers, applyServerProgress, applyServerState } from '@/features/dashboard';

type EventData<K extends DzEventType> = Extract<DzEvent, { type: K }>['data'];

// One entry per event of the union: a new event in @dz/shared without one here fails the typecheck.
export type ServerEventHandlers = {
  [K in DzEventType]: (data: EventData<K>, queryClient: QueryClient) => void;
};

export const serverEventHandlers: ServerEventHandlers = {
  // Nothing to update: the stream marks the connection alive on any message.
  heartbeat: () => undefined,
  // The Activity timeline (E10-03) invalidates its query here; until it exists there is nothing
  // on screen to refresh.
  activity: () => undefined,
  // The Painel keeps the server state in the query cache; in the sample mode no stream is open.
  'server.state': applyServerState,
  'server.progress': applyServerProgress,
  players: applyPlayers,
  // The Painel (E6-05) writes the sample into the cache of the metrics; nothing shows it yet.
  'metrics.sample': () => undefined,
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
