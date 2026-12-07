import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  APP_TIME_ZONE,
  formatDateTime,
  formatDuration,
  formatRelative,
  formatTime,
  isSameDayInSaoPaulo,
} from './datetime';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe.each(['UTC', 'Asia/Tokyo'])('datetime with the machine time zone set to %s', (zone) => {
  const originalZone = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = zone;
  });

  afterAll(() => {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  });

  it('really runs under the requested machine time zone', () => {
    expect(new Date('2026-12-06T17:30:00Z').getHours()).toBe(zone === 'UTC' ? 17 : 2);
  });

  it('exposes the Brasilia time zone as the single app constant', () => {
    expect(APP_TIME_ZONE).toBe('America/Sao_Paulo');
  });

  describe('formatDateTime and formatTime', () => {
    it('converts UTC to Brasilia time', () => {
      expect(formatDateTime('2026-12-06T17:30:00Z')).toBe('06/12/2026 14:30');
      expect(formatTime('2026-12-06T17:30:00Z')).toBe('14:30');
    });

    it('accepts a Date', () => {
      expect(formatDateTime(new Date('2026-12-06T17:30:00Z'))).toBe('06/12/2026 14:30');
    });

    it('rolls back to the previous day at 02:30 UTC', () => {
      expect(formatDateTime('2026-12-07T02:30:00Z')).toBe('06/12/2026 23:30');
      expect(formatTime('2026-12-07T02:30:00Z')).toBe('23:30');
    });

    it('rolls back across the new year', () => {
      expect(formatDateTime('2027-01-01T01:00:00Z')).toBe('31/12/2026 22:00');
    });

    it('shows midnight as 00:00, never 24:00', () => {
      expect(formatTime('2026-12-06T03:00:00Z')).toBe('00:00');
    });

    it('keeps the fixed -03:00 offset in winter too, with no daylight saving', () => {
      expect(formatDateTime('2026-07-15T15:00:00Z')).toBe('15/07/2026 12:00');
    });

    it('applies the historical offset from Intl, not a fixed -03:00', () => {
      expect(formatDateTime('2018-12-15T15:00:00Z')).toBe('15/12/2018 13:00');
    });

    it('reads text without a designator as UTC', () => {
      expect(formatDateTime('2026-12-06T17:30:00')).toBe('06/12/2026 14:30');
      expect(formatDateTime('2026-12-06T17:30:00.123')).toBe('06/12/2026 14:30');
    });

    it('honors an explicit offset in the text', () => {
      expect(formatDateTime('2026-12-06T14:30:00-03:00')).toBe('06/12/2026 14:30');
    });

    it.each([null, undefined, '', 'not a date', new Date('nope')])(
      'shows a dash for %s',
      (value) => {
        expect(formatDateTime(value)).toBe('—');
        expect(formatTime(value)).toBe('—');
      },
    );
  });

  describe('isSameDayInSaoPaulo', () => {
    it('groups by the Brasilia calendar day, not the UTC one', () => {
      expect(isSameDayInSaoPaulo('2026-12-07T02:30:00Z', '2026-12-06T15:00:00Z')).toBe(true);
      expect(isSameDayInSaoPaulo('2026-12-07T02:30:00Z', '2026-12-07T03:00:00Z')).toBe(false);
    });

    it('is false when either value is missing or invalid', () => {
      expect(isSameDayInSaoPaulo(null, '2026-12-06T15:00:00Z')).toBe(false);
      expect(isSameDayInSaoPaulo('2026-12-06T15:00:00Z', 'bad')).toBe(false);
    });
  });

  describe('formatRelative', () => {
    const now = new Date('2026-12-06T17:30:00Z');
    const ago = (ms: number) => new Date(now.getTime() - ms);

    it('says "agora" under a minute and for dates in the future', () => {
      expect(formatRelative(ago(0), now)).toBe('agora');
      expect(formatRelative(ago(59_999), now)).toBe('agora');
      expect(formatRelative(ago(-2 * MIN), now)).toBe('agora');
    });

    it('shows minutes under an hour', () => {
      expect(formatRelative(ago(MIN), now)).toBe('há 1 min');
      expect(formatRelative(ago(5 * MIN), now)).toBe('há 5 min');
      expect(formatRelative(ago(59 * MIN), now)).toBe('há 59 min');
    });

    it('shows hours on the same Brasilia day', () => {
      expect(formatRelative(ago(HOUR), now)).toBe('há 1 h');
      expect(formatRelative(ago(2 * HOUR + 10 * MIN), now)).toBe('há 2 h');
    });

    it('says "ontem às" for the previous Brasilia day', () => {
      expect(formatRelative('2026-12-05T17:30:00Z', now)).toBe('ontem às 14:30');
    });

    it('uses the Brasilia midnight, not the UTC one, to decide "ontem"', () => {
      const afterMidnight = new Date('2026-12-07T05:30:00Z');
      expect(formatRelative('2026-12-07T03:30:00Z', afterMidnight)).toBe('há 2 h');
      expect(formatRelative('2026-12-07T02:30:00Z', afterMidnight)).toBe('ontem às 23:30');
    });

    it('counts days up to 7 and then shows the full date', () => {
      expect(formatRelative('2026-12-04T17:30:00Z', now)).toBe('há 2 dias');
      expect(formatRelative('2026-11-29T17:30:00Z', now)).toBe('há 7 dias');
      expect(formatRelative('2026-11-28T17:30:00Z', now)).toBe('28/11/2026 14:30');
    });

    it('shows a dash for missing or invalid values', () => {
      expect(formatRelative(null, now)).toBe('—');
      expect(formatRelative('bad', now)).toBe('—');
    });

    it('defaults "now" to the current time', () => {
      expect(formatRelative(new Date(Date.now() - 5 * MIN))).toBe('há 5 min');
    });

    it('stays correct a few days back', () => {
      expect(formatRelative(ago(3 * DAY), now)).toBe('há 3 dias');
    });
  });

  describe('formatDuration', () => {
    it('formats days, hours and minutes in the short design format', () => {
      expect(formatDuration(2 * HOUR + 15 * MIN)).toBe('2 h 15 min');
      expect(formatDuration(3 * DAY + 4 * HOUR + 30 * MIN)).toBe('3 d 4 h');
    });

    it('drops zero trailing parts', () => {
      expect(formatDuration(3 * DAY)).toBe('3 d');
      expect(formatDuration(2 * HOUR)).toBe('2 h');
      expect(formatDuration(45 * MIN)).toBe('45 min');
    });

    it('handles the limits', () => {
      expect(formatDuration(0)).toBe('menos de 1 min');
      expect(formatDuration(59_999)).toBe('menos de 1 min');
      expect(formatDuration(HOUR - 1)).toBe('59 min');
    });

    it.each([null, undefined, Number.NaN, -1, Number.POSITIVE_INFINITY])(
      'shows a dash for %s',
      (value) => {
        expect(formatDuration(value)).toBe('—');
      },
    );
  });
});
