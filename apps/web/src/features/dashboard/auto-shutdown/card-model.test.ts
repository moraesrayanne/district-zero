import { describe, expect, it } from 'vitest';

import { makeAutoShutdownState } from '@/test/msw';

import { cardStateOf, remainingMinutes } from './card-model';

const SERVER_NOW = '2026-12-08T12:00:00.000Z';
const MINUTE_MS = 60_000;
// The clock of this computer can be anywhere: it never enters the count.
const LOCAL_NOW = Date.parse('2031-01-01T00:00:00.000Z');

function at(minutes: number): string {
  return new Date(Date.parse(SERVER_NOW) + minutes * MINUTE_MS).toISOString();
}

describe('remainingMinutes', () => {
  it('counts from the server clock, not from the clock of this computer', () => {
    expect(remainingMinutes(at(18), SERVER_NOW, LOCAL_NOW, LOCAL_NOW)).toBe(18);
  });

  it('rounds up, so the card says "1 min" until the last second', () => {
    expect(remainingMinutes(at(18), SERVER_NOW, LOCAL_NOW, LOCAL_NOW + 17 * MINUTE_MS + 1000)).toBe(
      1,
    );
  });

  it('follows the time that passed since the answer', () => {
    expect(remainingMinutes(at(18), SERVER_NOW, LOCAL_NOW, LOCAL_NOW + 5 * MINUTE_MS)).toBe(13);
  });

  it('does not add a minute when the clock of the screen is older than the answer', () => {
    expect(remainingMinutes(at(18), SERVER_NOW, LOCAL_NOW, LOCAL_NOW - 20_000)).toBe(18);
  });

  it('never goes below one while the countdown is shown', () => {
    expect(remainingMinutes(at(2), SERVER_NOW, LOCAL_NOW, LOCAL_NOW + 10 * MINUTE_MS)).toBe(1);
  });
});

describe('cardStateOf', () => {
  const settings = { enabled: true, minutes: 30 };

  it('counting: minutes left and the start of the count', () => {
    const state = makeAutoShutdownState({
      settings,
      serverNow: SERVER_NOW,
      status: { phase: 'counting', startedAt: at(-12), until: at(18) },
    });

    expect(cardStateOf(state, LOCAL_NOW, LOCAL_NOW, 0)).toEqual({
      enabled: true,
      minutes: 30,
      playersOnline: 0,
      remainingMin: 18,
      countdownStartedAt: at(-12),
    });
  });

  it('paused: at least one player, even if the list of the Painel has not caught up', () => {
    const state = makeAutoShutdownState({ settings, status: { phase: 'paused' } });

    expect(cardStateOf(state, LOCAL_NOW, LOCAL_NOW, 0).playersOnline).toBe(1);
    expect(cardStateOf(state, LOCAL_NOW, LOCAL_NOW, 3).playersOnline).toBe(3);
  });

  it('suspended: the reason, no countdown', () => {
    const state = makeAutoShutdownState({
      settings,
      status: { phase: 'suspended', reason: 'backup_window', since: SERVER_NOW },
    });

    expect(cardStateOf(state, LOCAL_NOW, LOCAL_NOW, 2)).toEqual({
      enabled: true,
      minutes: 30,
      playersOnline: 0,
      suspendedReason: 'backup_window',
    });
  });

  it.each(['off', 'idle'] as const)('%s: nothing to count', (phase) => {
    const state = makeAutoShutdownState({ settings, status: { phase } });

    expect(cardStateOf(state, LOCAL_NOW, LOCAL_NOW, 2)).toEqual({
      enabled: true,
      minutes: 30,
      playersOnline: 0,
    });
  });
});
