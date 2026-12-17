import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { type GameBuildSource } from './ports';

export const GAME_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
// A source that stays silent for longer than two questions stops being believed: an old number
// would be compared with a game that may have been updated since.
export const GAME_UPDATE_MAX_AGE_MS = 2 * GAME_UPDATE_INTERVAL_MS;

export interface GameUpdate {
  branch: string;
  installedBuildId: string;
  latestBuildId: string;
}

export interface InstalledGame {
  buildId: string;
  branch: string | null;
}

export interface GameUpdateWatcher {
  // The installed build and the latest one of its branch, or null when either is not known. They
  // may be equal: the alert only exists when they differ.
  current(): GameUpdate | null;
  onChange(listener: () => void): () => void;
  // One question to the source. A failure is a line in the log and nothing more.
  check(): Promise<void>;
  start(): Promise<void>;
  stop(): void;
}

export interface GameUpdateWatcherDeps {
  source: GameBuildSource;
  appId: number;
  installed: () => InstalledGame | null;
  clock: Clock;
  logger: Pick<Logger, 'warn'>;
  repeat?: Repeater;
  intervalMs?: number;
}

// Asks the source for the latest build of the branch the game follows, at most every 6 hours, and
// keeps the answer in memory (ADR-0014). Only the app id leaves; whatever goes wrong stays quiet.
export function createGameUpdateWatcher(deps: GameUpdateWatcherDeps): GameUpdateWatcher {
  const { source, appId, installed, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  const intervalMs = deps.intervalMs ?? GAME_UPDATE_INTERVAL_MS;
  const listeners = new Set<() => void>();
  let answer: { branch: string; buildId: string; at: number } | null = null;
  // What the listeners were last told: the answer can expire between two questions.
  let told = 'null';
  let asking: Promise<void> | null = null;
  let stopRepeating: (() => void) | null = null;

  const branchOf = (game: InstalledGame) => game.branch ?? 'public';

  function current(): GameUpdate | null {
    const game = installed();
    if (game === null || answer === null) return null;
    if (answer.branch !== branchOf(game)) return null;
    if (clock.now().getTime() - answer.at > GAME_UPDATE_MAX_AGE_MS) return null;
    return { branch: answer.branch, installedBuildId: game.buildId, latestBuildId: answer.buildId };
  }

  async function ask() {
    const game = installed();
    if (game === null) return;
    const branch = branchOf(game);
    try {
      const buildId = await source.latestBuildId(appId, branch);
      if (buildId === null) {
        answer = null;
        logger.warn({}, 'the branch of the game is not in the answer of the source of builds');
      } else {
        answer = { branch, buildId, at: clock.now().getTime() };
      }
    } catch (error) {
      // Only the kind of failure: the message of a network error may hold the address.
      logger.warn(
        { reason: error instanceof Error ? error.name : 'unknown' },
        'could not ask the source of builds for the latest version of the game',
      );
    }
    const now = JSON.stringify(current());
    if (now === told) return;
    told = now;
    for (const listener of listeners) listener();
  }

  // One question at a time: a slow answer is not asked again over.
  function check() {
    asking ??= ask().finally(() => {
      asking = null;
    });
    return asking;
  }

  return {
    current,

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    check,

    // The first question does not hold the start of the API: the source may take its 10 seconds.
    start() {
      stopRepeating?.();
      stopRepeating = repeat(check, intervalMs);
      void check();
      return Promise.resolve();
    },

    stop() {
      stopRepeating?.();
      stopRepeating = null;
      listeners.clear();
    },
  };
}
