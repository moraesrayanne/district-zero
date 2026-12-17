import type { AutoShutdownState } from '@dz/shared';

import type { AutoShutdownCardProps } from '@/shared/ui/AutoShutdownCard';

const MINUTE_MS = 60_000;

type CardState = Pick<
  AutoShutdownCardProps,
  | 'enabled'
  | 'minutes'
  | 'remainingMin'
  | 'countdownStartedAt'
  | 'playersOnline'
  | 'suspendedReason'
>;

// The server sends no "minutes left": they are counted here from `until`, against the clock of the
// server. `serverNowAtReceipt` was read at `receivedAt` on the clock of this computer, so the
// difference between this computer's clock and the server's never enters the count; only the time
// that passed since the answer does. `now` is renewed every 30 s, so it can be older than the
// answer: that time counts as zero, never as a minute given back.
export function remainingMinutes(
  until: string,
  serverNowAtReceipt: string,
  receivedAt: number,
  now: number,
): number {
  const serverNow = Date.parse(serverNowAtReceipt) + Math.max(0, now - receivedAt);
  // Never zero while the countdown is shown: the server is about to stop it, or already did.
  return Math.max(1, Math.ceil((Date.parse(until) - serverNow) / MINUTE_MS));
}

// What the card shows for the state of the server. The phase is the server's own word: when it says
// players are online the card pauses even if the list of the Painel has not caught up yet.
export function cardStateOf(
  state: AutoShutdownState,
  receivedAt: number,
  now: number,
  playersListed: number,
): CardState {
  const { settings, status } = state;
  const base = { enabled: settings.enabled, minutes: settings.minutes, playersOnline: 0 };
  switch (status.phase) {
    case 'counting':
      return {
        ...base,
        remainingMin: remainingMinutes(status.until, state.serverNow, receivedAt, now),
        countdownStartedAt: status.startedAt,
      };
    case 'paused':
      return { ...base, playersOnline: Math.max(1, playersListed) };
    case 'suspended':
      return { ...base, suspendedReason: status.reason };
    case 'off':
    case 'idle':
      return base;
  }
}
