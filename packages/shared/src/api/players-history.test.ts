import { describe, expect, it } from 'vitest';
import { PLAYER_HISTORY_RETENTION_DAYS } from '../domain/players-history';
import {
  PLAYER_HISTORY_DEFAULT_DAYS,
  PLAYER_HISTORY_PAGE_MAX,
  PlayerHistoryPage,
  PlayerHistoryQuery,
  PlayerSession,
} from './players-history';

describe('PlayerHistoryQuery', () => {
  it('goes back 7 days with the default page when nothing is asked', () => {
    expect(PlayerHistoryQuery.parse({})).toEqual({ days: PLAYER_HISTORY_DEFAULT_DAYS, limit: 100 });
  });

  it('accepts a window up to the retention and no more', () => {
    expect(PlayerHistoryQuery.parse({ days: String(PLAYER_HISTORY_RETENTION_DAYS) }).days).toBe(
      PLAYER_HISTORY_RETENTION_DAYS,
    );
    expect(PlayerHistoryQuery.safeParse({ days: PLAYER_HISTORY_RETENTION_DAYS + 1 }).success).toBe(
      false,
    );
    expect(PlayerHistoryQuery.safeParse({ days: 0 }).success).toBe(false);
  });

  it('limits the page and refuses a filter by name or anything else', () => {
    expect(PlayerHistoryQuery.safeParse({ limit: PLAYER_HISTORY_PAGE_MAX + 1 }).success).toBe(
      false,
    );
    expect(PlayerHistoryQuery.safeParse({ name: 'Jogador1' }).success).toBe(false);
  });
});

describe('PlayerSession', () => {
  const visit = { name: 'Jogador1', joinedAt: '2026-12-10T10:00:00.000Z', leftAt: null };

  it('has a name and two times, the second null while the player is online', () => {
    expect(PlayerSession.parse(visit)).toEqual(visit);
  });

  it('refuses a SteamID, an IP or a position that slipped in', () => {
    for (const extra of [{ steamId: '1' }, { ip: '203.0.113.7' }, { position: [1, 2, 0] }]) {
      expect(PlayerSession.safeParse({ ...visit, ...extra }).success).toBe(false);
    }
  });
});

describe('PlayerHistoryPage', () => {
  it('carries the server time and the retention along with the visits', () => {
    const page = {
      items: [],
      nextCursor: null,
      serverNow: '2026-12-10T12:00:00.000Z',
      retentionDays: 90,
    };

    expect(PlayerHistoryPage.parse(page)).toEqual(page);
  });
});
