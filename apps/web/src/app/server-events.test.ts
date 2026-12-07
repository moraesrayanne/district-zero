import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { makeHeartbeatEvent } from '@/test/msw';

import { handleServerEvent, serverEventHandlers, type ServerEventHandlers } from './server-events';

describe('handleServerEvent', () => {
  it('calls the entry of the event type with its data and the query client', () => {
    const queryClient = new QueryClient();
    const heartbeat = vi.fn();
    const handlers: ServerEventHandlers = { ...serverEventHandlers, heartbeat };
    const event = makeHeartbeatEvent();

    handleServerEvent(event, queryClient, handlers);

    expect(heartbeat).toHaveBeenCalledExactlyOnceWith(event.data, queryClient);
  });

  it('needs an entry for every event type of the contract', () => {
    // @ts-expect-error heartbeat is missing: a new event in @dz/shared breaks the typecheck the same way
    const incomplete: ServerEventHandlers = {};

    expect(incomplete).toEqual({});
  });
});
