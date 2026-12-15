import type { InternalState, RestartStreak } from './types';

// How many restarts in a row made by Docker (the restart policy), none of them reaching SERVER
// STARTED, before the status is "Falhou ao ligar". One restart can be a crash that does not come
// back; the third in a row is the game failing at the same point every time (for instance SteamCMD
// failing the update on every boot), and with the 10-minute limit not applying to a container the
// dashboard did not start, the panel would otherwise say "Ligando" for ever.
export const RESTART_LOOP_LIMIT = 3;

export const NO_RESTART_STREAK: RestartStreak = { count: 0, since: null };

// "Falhou ao ligar" because the game restarts in a loop, as opposed to the time limit or to the
// game stopping once.
export function isRestartLoop(state: Pick<InternalState, 'status' | 'restartStreak'>): boolean {
  return state.status === 'failed' && state.restartStreak.count >= RESTART_LOOP_LIMIT;
}
