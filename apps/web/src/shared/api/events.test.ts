import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeEventSource } from '@/test/fake-event-source';

import {
  createEventStream,
  RECONNECT_DELAYS_MS,
  SILENCE_TIMEOUT_MS,
  type ConnectionStatus,
  type EventStream,
} from './events';

const HEARTBEAT = JSON.stringify({ at: '2026-01-01T00:00:00.000Z' });

const streams: EventStream[] = [];

function start() {
  const onEvent = vi.fn();
  const statuses: ConnectionStatus[] = [];
  const stream = createEventStream({
    onEvent,
    onStatus: (status) => statuses.push(status),
    EventSourceImpl: FakeEventSource,
  });
  streams.push(stream);
  return { onEvent, statuses, stream };
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
});

afterEach(() => {
  for (const stream of streams.splice(0)) stream.close();
  setVisibility('visible');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createEventStream', () => {
  it('connects to /api/events and goes online when it opens', () => {
    const { statuses } = start();

    expect(FakeEventSource.latest.url).toBe('/api/events');
    expect(statuses).toEqual(['connecting']);

    FakeEventSource.latest.open();

    expect(statuses).toEqual(['connecting', 'online']);
  });

  describe('events', () => {
    it('passes a valid event to onEvent', () => {
      const { onEvent } = start();
      FakeEventSource.latest.open();

      FakeEventSource.latest.emit('heartbeat', HEARTBEAT);

      expect(onEvent).toHaveBeenCalledExactlyOnceWith({
        type: 'heartbeat',
        data: { at: '2026-01-01T00:00:00.000Z' },
      });
    });

    it.each([
      ['data that does not match the contract', 'heartbeat', JSON.stringify({ at: 'yesterday' })],
      ['data that is not JSON', 'heartbeat', '{broken'],
    ])('ignores %s, warns, and keeps the connection', (_name, type, data) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { onEvent, statuses } = start();
      FakeEventSource.latest.open();

      FakeEventSource.latest.emit(type, data);
      FakeEventSource.latest.emit('heartbeat', HEARTBEAT);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(onEvent).toHaveBeenCalledTimes(1);
      expect(statuses.at(-1)).toBe('online');
      expect(FakeEventSource.instances).toHaveLength(1);
    });

    it('does not listen to a type the contract does not know', () => {
      const { onEvent } = start();
      FakeEventSource.latest.open();

      FakeEventSource.latest.emit('unknown.event', JSON.stringify({ a: 1 }));

      expect(onEvent).not.toHaveBeenCalled();
    });
  });

  describe('silence', () => {
    it('goes offline and connects again after 45 s without a message', () => {
      const { statuses } = start();
      FakeEventSource.latest.open();

      vi.advanceTimersByTime(SILENCE_TIMEOUT_MS - 1);
      expect(statuses.at(-1)).toBe('online');

      vi.advanceTimersByTime(1);

      expect(statuses.at(-1)).toBe('offline');
      expect(FakeEventSource.instances).toHaveLength(2);
      expect(FakeEventSource.instances[0]!.readyState).toBe(2);
    });

    it('stays online while heartbeats keep coming', () => {
      const { statuses } = start();
      FakeEventSource.latest.open();

      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(15_000);
        FakeEventSource.latest.emit('heartbeat', HEARTBEAT);
      }

      expect(statuses).toEqual(['connecting', 'online']);
      expect(FakeEventSource.instances).toHaveLength(1);
    });

    it('counts a connection that never opens as silent too', () => {
      const { statuses } = start();

      vi.advanceTimersByTime(SILENCE_TIMEOUT_MS);

      expect(statuses).toEqual(['connecting', 'offline']);
      expect(FakeEventSource.instances).toHaveLength(2);
    });
  });

  describe('errors and reconnection', () => {
    it('goes offline on an error and leaves the retry to the browser while it is connecting', () => {
      const { statuses } = start();
      FakeEventSource.latest.open();

      FakeEventSource.latest.fail();
      vi.advanceTimersByTime(10_000);

      expect(statuses).toEqual(['connecting', 'online', 'offline']);
      expect(FakeEventSource.instances).toHaveLength(1);

      FakeEventSource.latest.open();
      expect(statuses.at(-1)).toBe('online');
    });

    it('reconnects by hand with a growing wait when the browser gave up', () => {
      start();
      FakeEventSource.latest.open();
      FakeEventSource.latest.fail({ closed: true });

      const created = [FakeEventSource.instances.length];
      for (const delay of [...RECONNECT_DELAYS_MS, 10_000, 10_000]) {
        vi.advanceTimersByTime(delay - 1);
        expect(FakeEventSource.instances).toHaveLength(created.at(-1)!);
        vi.advanceTimersByTime(1);
        expect(FakeEventSource.instances).toHaveLength(created.at(-1)! + 1);
        created.push(FakeEventSource.instances.length);
        FakeEventSource.latest.fail({ closed: true });
      }
    });

    it('starts the wait over after a connection opens', () => {
      start();
      FakeEventSource.latest.fail({ closed: true });
      vi.advanceTimersByTime(1_000);
      FakeEventSource.latest.fail({ closed: true });
      vi.advanceTimersByTime(2_000);

      FakeEventSource.latest.open();
      FakeEventSource.latest.fail({ closed: true });
      const before = FakeEventSource.instances.length;
      vi.advanceTimersByTime(1_000);

      expect(FakeEventSource.instances).toHaveLength(before + 1);
    });
  });

  describe('visibility', () => {
    it('reconnects at once when the tab becomes visible while offline', () => {
      const { statuses } = start();
      FakeEventSource.latest.open();
      setVisibility('hidden');
      FakeEventSource.latest.fail({ closed: true });

      setVisibility('visible');

      expect(statuses.at(-1)).toBe('offline');
      expect(FakeEventSource.instances).toHaveLength(2);

      // The pending timer of the old attempt must not open a third one.
      vi.advanceTimersByTime(1_000);
      expect(FakeEventSource.instances).toHaveLength(2);
    });

    it('does nothing when the tab becomes visible while online', () => {
      start();
      FakeEventSource.latest.open();

      setVisibility('hidden');
      setVisibility('visible');

      expect(FakeEventSource.instances).toHaveLength(1);
    });

    it('does nothing while the tab is hidden', () => {
      start();
      FakeEventSource.latest.open();
      FakeEventSource.latest.fail({ closed: true });

      setVisibility('hidden');

      expect(FakeEventSource.instances).toHaveLength(1);
    });
  });

  describe('close', () => {
    it('closes the connection and stops every timer and listener', () => {
      const { stream } = start();
      FakeEventSource.latest.open();
      FakeEventSource.latest.fail({ closed: true });

      stream.close();
      vi.advanceTimersByTime(SILENCE_TIMEOUT_MS * 2);
      setVisibility('visible');

      expect(FakeEventSource.instances).toHaveLength(1);
      expect(FakeEventSource.latest.readyState).toBe(2);
    });
  });
});
