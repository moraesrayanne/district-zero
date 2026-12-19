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

describe('DzEvent changes', () => {
  it('accepts the count of pending changes, and only that', () => {
    const event = { type: 'changes', data: { pendingCount: 3 } };

    expect(DzEvent.parse(event)).toEqual(event);
    expect(DzEvent.safeParse({ type: 'changes', data: { pendingCount: 0 } }).success).toBe(true);
  });

  it.each([
    ['a negative count', { pendingCount: -1 }],
    ['a count that is not whole', { pendingCount: 1.5 }],
    ['a missing count', {}],
    ['a field beyond the contract', { pendingCount: 1, changes: [] }],
  ])('rejects %s', (_name, data) => {
    expect(DzEvent.safeParse({ type: 'changes', data }).success).toBe(false);
  });
});

describe('DzEvent metrics.sample', () => {
  const sample = {
    at: '2026-03-04T10:00:00.000Z',
    state: 'running',
    cpu: 37.5,
    memUsed: 3_000,
    memLimit: 8_000,
    netRx: 100,
    netTx: 200,
    diskUsed: 40,
    diskTotal: 100,
  };

  it('accepts a sample', () => {
    const event = { type: 'metrics.sample', data: sample };

    expect(DzEvent.parse(event)).toEqual(event);
  });

  it('accepts a sample of a stopped server, with null values', () => {
    const data = { ...sample, state: 'stopped', cpu: null, memUsed: null, netRx: null };

    expect(DzEvent.safeParse({ type: 'metrics.sample', data }).success).toBe(true);
  });

  it.each([
    ['a state that does not exist', { ...sample, state: 'on' }],
    ['a date that is not ISO', { ...sample, at: 'now' }],
    ['a missing value', { ...sample, cpu: undefined }],
    ['a field beyond the contract', { ...sample, container: 'game' }],
  ])('rejects %s', (_name, data) => {
    expect(DzEvent.safeParse({ type: 'metrics.sample', data }).success).toBe(false);
  });
});

describe('DzEvent mods.status', () => {
  const event = {
    type: 'mods.status',
    data: { checkedAt: '2026-12-09T12:05:00.000Z', newlyFailed: ['SampleMod'] },
  };

  it('accepts the date of the check and the Mod IDs that newly failed', () => {
    expect(DzEvent.parse(event)).toEqual(event);
  });

  it.each([
    ['a date that is not ISO', { checkedAt: 'now', newlyFailed: [] }],
    ['a missing list', { checkedAt: '2026-12-09T12:05:00.000Z' }],
    [
      'a field beyond the contract',
      { checkedAt: '2026-12-09T12:05:00.000Z', newlyFailed: [], x: 1 },
    ],
  ])('rejects %s', (_name, data) => {
    expect(DzEvent.safeParse({ type: 'mods.status', data }).success).toBe(false);
  });
});

describe('DzEvent autoshutdown', () => {
  const state = {
    settings: { enabled: true, minutes: 30 },
    status: {
      phase: 'counting',
      startedAt: '2026-12-16T12:00:00.000Z',
      until: '2026-12-16T12:30:00.000Z',
    },
    lastIdleStopAt: null,
    serverNow: '2026-12-16T12:05:00.000Z',
  };

  it('carries the whole state, with the server clock', () => {
    const event = { type: 'autoshutdown', data: state };

    expect(DzEvent.parse(event)).toEqual(event);
  });

  it.each([
    ['a missing server clock', { ...state, serverNow: undefined }],
    ['a field beyond the contract', { ...state, remainingMin: 25 }],
    ['minutes out of the range', { ...state, settings: { enabled: true, minutes: 5 } }],
  ])('rejects %s', (_name, data) => {
    expect(DzEvent.safeParse({ type: 'autoshutdown', data }).success).toBe(false);
  });
});
