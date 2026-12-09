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

  it('reads the list of pending changes again when they change', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    handleServerEvent({ type: 'changes', data: { pendingCount: 2 } }, queryClient);

    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['changes'] });
  });

  it('reads the installed list again when a start was checked', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    handleServerEvent(
      {
        type: 'mods.status',
        data: { checkedAt: '2026-12-09T12:05:00.000Z', newlyFailed: ['SampleMod'] },
      },
      queryClient,
    );

    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['mods', 'installed'] });
  });

  it('needs an entry for every event type of the contract', () => {
    // @ts-expect-error heartbeat is missing: a new event in @dz/shared breaks the typecheck the same way
    const incomplete: ServerEventHandlers = {};

    expect(incomplete).toEqual({});
  });
});
