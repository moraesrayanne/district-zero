import type { DzEvent } from '@dz/shared/events';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';

import {
  createEventStream,
  type ConnectionStatus,
  type EventSourceConstructor,
} from '@/shared/api/events';

// One EventSource per tab, so the status is one value for the whole page.
let connectionStatus: ConnectionStatus = 'connecting';
const listeners = new Set<() => void>();

function setConnectionStatus(next: ConnectionStatus) {
  if (next === connectionStatus) return;
  connectionStatus = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useConnectionStatus(): ConnectionStatus {
  return useSyncExternalStore(subscribe, () => connectionStatus);
}

interface UseServerEventsOptions {
  EventSourceImpl?: EventSourceConstructor;
  // False opens no connection at all (the sample mode has no server to listen to).
  enabled?: boolean;
}

// Used once, by the app shell. Which cache entry each event touches is the shell's call (the
// shared/ layer cannot import the features), so the handler comes in as a parameter.
export function useServerEvents(
  onEvent: (event: DzEvent, queryClient: QueryClient) => void,
  { EventSourceImpl, enabled = true }: UseServerEventsOptions = {},
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    let wasOffline = false;

    const stream = createEventStream({
      EventSourceImpl,
      onEvent: (event) => onEvent(event, queryClient),
      onStatus: (status) => {
        setConnectionStatus(status);
        if (status === 'offline') wasOffline = true;
        if (status !== 'online' || !wasOffline) return;
        // Events missed while offline are not replayed: refetch what is on screen instead.
        wasOffline = false;
        void queryClient.invalidateQueries();
      },
    });

    return () => {
      stream.close();
      setConnectionStatus('connecting');
    };
  }, [queryClient, onEvent, EventSourceImpl, enabled]);
}
