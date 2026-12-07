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
