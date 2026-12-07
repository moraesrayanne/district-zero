import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeHeartbeatEvent } from './factories';
import { mockServerEvents } from './sse';

const sources: EventSource[] = [];

function open(url = '/api/events') {
  const source = new EventSource(url);
  sources.push(source);
  return source;
}

afterEach(() => {
  for (const source of sources.splice(0)) source.close();
});

describe('mockServerEvents', () => {
  it('delivers an event to an open EventSource', async () => {
    const stream = mockServerEvents();
    const source = open();
    const onHeartbeat = vi.fn<(event: MessageEvent<string>) => void>();
    source.addEventListener('heartbeat', (event) => onHeartbeat(event as MessageEvent<string>));
    await stream.waitForConnection();

    const event = makeHeartbeatEvent({ data: { at: '2026-01-01T00:00:00.000Z' } });
    stream.send(event);

    await vi.waitFor(() => expect(onHeartbeat).toHaveBeenCalledTimes(1));
    expect(JSON.parse(onHeartbeat.mock.calls[0]![0].data)).toEqual(event.data);
  });

  it('refuses to send when nobody is connected', () => {
    const stream = mockServerEvents();

    expect(() => stream.send(makeHeartbeatEvent())).toThrow(/no open connection/);
  });

  it('fires the error on the client when the connection drops, and reconnects after restore', async () => {
    const stream = mockServerEvents();
    const source = open();
    const onError = vi.fn();
    source.addEventListener('error', onError);
    await stream.waitForConnection();

    stream.drop();

    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(stream.connections).toBe(0);

    stream.restore();
    await stream.waitForConnection();
    expect(stream.connections).toBe(1);
  });

  it('stops counting a connection the client closed', async () => {
    const stream = mockServerEvents();
    const source = open();
    await stream.waitForConnection();

    source.close();

    await vi.waitFor(() => expect(stream.connections).toBe(0));
  });
});
