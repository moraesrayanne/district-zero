import { describe, expect, it } from 'vitest';
import { AutoShutdownBody, AutoShutdownResponse } from './auto-shutdown';

describe('AutoShutdownResponse', () => {
  const state = {
    settings: { enabled: true, minutes: 30 },
    status: { phase: 'paused' },
    lastIdleStopAt: '2026-12-15T04:10:00.000Z',
    serverNow: '2026-12-16T12:00:00.000Z',
  };

  it('has the settings, the status, the last stop and the server clock', () => {
    expect(AutoShutdownResponse.parse(state)).toEqual(state);
    expect(
      AutoShutdownResponse.parse({ ...state, lastIdleStopAt: null }).lastIdleStopAt,
    ).toBeNull();
  });

  it('sends no minutes left: the web app counts them from `until` and `serverNow`', () => {
    expect(AutoShutdownResponse.safeParse({ ...state, remainingMin: 12 }).success).toBe(false);
    expect(AutoShutdownResponse.safeParse({ ...state, serverNow: undefined }).success).toBe(false);
    expect(AutoShutdownResponse.safeParse({ ...state, lastIdleStopAt: undefined }).success).toBe(
      false,
    );
  });
});

describe('AutoShutdownBody', () => {
  it.each([{ enabled: false }, { minutes: 60 }, { enabled: true, minutes: 15 }])(
    'accepts %j',
    (body) => {
      expect(AutoShutdownBody.parse(body)).toEqual(body);
    },
  );

  it.each([
    ['an empty body', {}],
    ['a body with only undefined fields', { enabled: undefined }],
    ['a key that does not exist', { minutes: 30, extra: true }],
    ['only a key that does not exist', { delay: 30 }],
    ['minutes out of the range', { minutes: 5 }],
    ['minutes out of the step', { minutes: 12 }],
    ['minutes that are not an integer', { minutes: 30.5 }],
    ['minutes as text', { minutes: '30' }],
    ['enabled as text', { enabled: 'true' }],
  ])('rejects %s', (_name, body) => {
    expect(AutoShutdownBody.safeParse(body).success).toBe(false);
  });
});
