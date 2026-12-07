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
