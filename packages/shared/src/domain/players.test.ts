import { describe, expect, it } from 'vitest';
import { DzEvent } from '../events';
import { OnlinePlayers } from './players';

const CHECKED_AT = '2026-12-05T20:30:00.000Z';

describe('OnlinePlayers', () => {
  it('accepts a known list, with or without players', () => {
    const list = {
      certainty: 'known',
      players: [{ name: 'Jogador1', since: '2026-12-05T20:26:10.000Z' }],
      emptySince: null,
      checkedAt: CHECKED_AT,
    };

    expect(OnlinePlayers.parse(list)).toEqual(list);
    expect(OnlinePlayers.safeParse({ ...list, players: [], emptySince: CHECKED_AT }).success).toBe(
      true,
    );
  });

  it('accepts an unknown list with its reason, and no players', () => {
    const list = { certainty: 'unknown', reason: 'LOG_UNREADABLE', checkedAt: CHECKED_AT };

    expect(OnlinePlayers.parse(list)).toEqual(list);
  });

  it.each([
    [
      'an unknown list with players',
      { certainty: 'unknown', reason: 'STALE', players: [], checkedAt: CHECKED_AT },
    ],
    [
      'a reason that does not exist',
      { certainty: 'unknown', reason: 'OTHER', checkedAt: CHECKED_AT },
    ],
    [
      'a player with a SteamID',
      {
        certainty: 'known',
        players: [{ name: 'Jogador1', since: null, steamId: '76561190000000001' }],
        emptySince: null,
        checkedAt: CHECKED_AT,
      },
    ],
    [
      'a known list with no players field',
      { certainty: 'known', emptySince: null, checkedAt: CHECKED_AT },
    ],
  ])('rejects %s', (_name, value) => {
    expect(OnlinePlayers.safeParse(value).success).toBe(false);
  });

  it('travels on the event stream', () => {
    const event = {
      type: 'players',
      data: { certainty: 'unknown', reason: 'LOG_NOT_FOUND', checkedAt: CHECKED_AT },
    };

    expect(DzEvent.parse(event)).toEqual(event);
  });
});
