import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeEventSource } from '@/test/fake-event-source';
import { makeHeartbeatEvent } from '@/test/msw';

import { useConnectionStatus, useServerEvents } from './useServerEvents';

const HEARTBEAT_DATA = makeHeartbeatEvent().data;
const HEARTBEAT = JSON.stringify(HEARTBEAT_DATA);

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function setup(onEvent = vi.fn()) {
  return renderHook(
    () => {
      useServerEvents(onEvent, { EventSourceImpl: FakeEventSource });
      return useConnectionStatus();
    },
    { wrapper },
  );
}

beforeEach(() => {
  FakeEventSource.reset();
  queryClient = new QueryClient();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useServerEvents', () => {
  it('opens a single connection and reports the status', () => {
    const { result } = setup();
    expect(result.current).toBe('connecting');

    act(() => FakeEventSource.latest.open());

    expect(result.current).toBe('online');
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('passes each event and the query client to the handler', () => {
    const onEvent = vi.fn();
    setup(onEvent);
    act(() => FakeEventSource.latest.open());

    act(() => FakeEventSource.latest.emit('heartbeat', HEARTBEAT));

    expect(onEvent).toHaveBeenCalledExactlyOnceWith(
      { type: 'heartbeat', data: HEARTBEAT_DATA },
      queryClient,
    );
  });

  it('refetches the queries once when it comes back online after being offline', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = setup();
    act(() => FakeEventSource.latest.open());
    expect(invalidate).not.toHaveBeenCalled();

    act(() => FakeEventSource.latest.fail());
    expect(result.current).toBe('offline');
    expect(invalidate).not.toHaveBeenCalled();

    act(() => FakeEventSource.latest.open());

    expect(result.current).toBe('online');
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('does not refetch when the first connection opens', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    setup();

    act(() => FakeEventSource.latest.open());

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('closes the connection and goes back to connecting when unmounted', () => {
    const { result, unmount } = setup();
    act(() => FakeEventSource.latest.open());

    unmount();

    expect(FakeEventSource.latest.readyState).toBe(2);
    const { result: next } = renderHook(() => useConnectionStatus());
    expect(next.current).toBe('connecting');
    expect(result.current).toBe('online');
  });
});
