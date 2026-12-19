import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { type DzEvent } from '@dz/shared/events';
import { EventBus } from './event-bus';

const heartbeat: DzEvent = { type: 'heartbeat', data: { at: '2026-01-01T12:00:00.000Z' } };

describe('EventBus', () => {
  it('delivers each published event to every subscriber', () => {
    const bus = new EventBus();
    const first = vi.fn();
    const second = vi.fn();
    bus.subscribe(first);
    bus.subscribe(second);

    bus.publish(heartbeat);

    expect(first).toHaveBeenCalledExactlyOnceWith(heartbeat);
    expect(second).toHaveBeenCalledExactlyOnceWith(heartbeat);
  });

  it('drops an event nobody listens to', () => {
    const bus = new EventBus();

    expect(() => bus.publish(heartbeat)).not.toThrow();
  });

  it('stops delivering after unsubscribe and leaves the others alone', () => {
    const bus = new EventBus();
    const leaving = vi.fn();
    const staying = vi.fn();
    const unsubscribe = bus.subscribe(leaving);
    bus.subscribe(staying);

    unsubscribe();
    bus.publish(heartbeat);

    expect(leaving).not.toHaveBeenCalled();
    expect(staying).toHaveBeenCalledOnce();
    expect(bus.subscriberCount).toBe(1);
  });

  it('keeps delivering when a subscriber throws, and reports the error', () => {
    const failure = new Error('boom');
    const onListenerError = vi.fn();
    const bus = new EventBus({ onListenerError });
    const after = vi.fn();
    bus.subscribe(() => {
      throw failure;
    });
    bus.subscribe(after);

    expect(() => bus.publish(heartbeat)).not.toThrow();

    expect(after).toHaveBeenCalledOnce();
    expect(onListenerError).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it('accepts many subscribers without a listener warning', () => {
    const bus = new EventBus();
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    for (let index = 0; index < 25; index++) bus.subscribe(() => undefined);

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('only compiles for events in the contract', () => {
    const bus = new EventBus();

    expectTypeOf<Parameters<EventBus['publish']>[0]>().toEqualTypeOf<DzEvent>();
    // @ts-expect-error "unknown" is not an event type in @dz/shared
    expect(() => bus.publish({ type: 'unknown', data: {} })).not.toThrow();
    // @ts-expect-error the data does not match the heartbeat schema
    expect(() => bus.publish({ type: 'heartbeat', data: { at: 1 } })).not.toThrow();
  });
});
