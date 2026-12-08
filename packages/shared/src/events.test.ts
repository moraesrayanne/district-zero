import { describe, expect, it } from 'vitest';
import { DzEvent } from './events';

describe('DzEvent', () => {
  it('accepts a heartbeat with an ISO UTC date', () => {
    const event = { type: 'heartbeat', data: { at: '2026-01-01T12:00:15.000Z' } };

    expect(DzEvent.parse(event)).toEqual(event);
  });

  it.each([
    ['an unknown type', { type: 'unknown', data: {} }],
    ['a missing date', { type: 'heartbeat', data: {} }],
    ['a date that is not ISO', { type: 'heartbeat', data: { at: 'yesterday' } }],
    ['a date with an offset', { type: 'heartbeat', data: { at: '2026-01-01T12:00:00+02:00' } }],
  ])('rejects %s', (_name, event) => {
    expect(DzEvent.safeParse(event).success).toBe(false);
  });
});

describe('DzEvent activity', () => {
  it('accepts the id of a new record', () => {
    const event = { type: 'activity', data: { id: 7 } };

    expect(DzEvent.parse(event)).toEqual(event);
  });

  it.each([
    ['a missing id', { type: 'activity', data: {} }],
    ['an id that is not an integer', { type: 'activity', data: { id: 1.5 } }],
    ['an id that is not positive', { type: 'activity', data: { id: 0 } }],
  ])('rejects %s', (_name, event) => {
    expect(DzEvent.safeParse(event).success).toBe(false);
  });

  it('drops any field beyond the id, so the IP cannot ride along', () => {
    const parsed = DzEvent.parse({ type: 'activity', data: { id: 7, ip: '203.0.113.9' } });

    expect(parsed).toEqual({ type: 'activity', data: { id: 7 } });
  });
});

describe('DzEvent server.state and server.progress', () => {
  const state = {
    status: 'starting',
    statusSince: '2026-12-08T12:00:00.000Z',
    step: 'init',
    progress: null,
    operation: null,
    externalStart: false,
    incident: null,
    game: null,
    onlineSince: null,
    onlineSinceApprox: false,
    backup: { running: false, since: null },
    writes: { blocked: false },
    simulated: false,
    controller: 'ok',
    observedAt: '2026-12-08T12:00:00.000Z',
  };

  it('accepts the whole server state', () => {
    const event = { type: 'server.state', data: state };

    expect(DzEvent.parse(event)).toEqual(event);
  });

  it('accepts the step and the percent of an update', () => {
    const event = { type: 'server.progress', data: { step: 'update', percent: 42.5 } };

    expect(DzEvent.parse(event)).toEqual(event);
  });

  it.each([
    [
      'a state with a field beyond the contract',
      { type: 'server.state', data: { ...state, ip: '1' } },
    ],
    ['a progress with no percent', { type: 'server.progress', data: { step: 'update' } }],
    [
      'a progress with a percent above 100',
      { type: 'server.progress', data: { step: 'update', percent: 101 } },
    ],
    [
      'a progress with a field beyond the contract',
      { type: 'server.progress', data: { step: 'update', percent: 1, line: 'x' } },
    ],
  ])('rejects %s', (_name, event) => {
    expect(DzEvent.safeParse(event).success).toBe(false);
  });
});
