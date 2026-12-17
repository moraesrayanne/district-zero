import { type Logger } from '../../platform/logger';
import { type IngestFrom } from './ingest-from';
import { type PlayerSessionsRepository } from './repository';

// A name of the game is at most a few dozen characters; one that is not text of one line, or is
// far longer, is not a name and is not kept.
export const PLAYER_NAME_MAX_LENGTH = 100;
const CONTROL_CHARACTERS = /\p{Cc}/u;

// The same shape as the sink of the players service, without importing that module: the composition
// root plugs the one into the other.
export interface PlayerPresence {
  kind: 'joined' | 'left';
  name: string;
  at: Date;
}

export interface PlayerHistory {
  record(event: PlayerPresence): Promise<void>;
  endOpenVisits(at: Date): Promise<void>;
}

export interface PlayerHistoryDeps {
  sessions: Pick<PlayerSessionsRepository, 'open' | 'close' | 'closeOpenBefore'>;
  ingestFrom: IngestFrom;
  logger: Pick<Logger, 'warn'>;
}

export function isKeepableName(name: string): boolean {
  if (name.trim() === '') return false;
  if (name.length > PLAYER_NAME_MAX_LENGTH) return false;
  return !CONTROL_CHARACTERS.test(name);
}

// Turns the joins and leaves of the log into visits. Only the name and the time of the log come
// in: the SteamID and the position of the line never reach this far. Everything here can happen
// twice (the file is read again after a restart) and leaves the same rows.
export function createPlayerHistory(deps: PlayerHistoryDeps): PlayerHistory {
  const { sessions, ingestFrom, logger } = deps;
  let from: Promise<Date | null> | null = null;

  // Nothing before the instant the history was turned on is ever kept. A failed read is tried
  // again on the next event.
  async function ingestStart(): Promise<Date | null> {
    from ??= ingestFrom.get().catch((error: unknown) => {
      from = null;
      throw error;
    });
    return from;
  }

  return {
    async record(event) {
      const start = await ingestStart();
      if (start === null || event.at.getTime() < start.getTime()) return;
      if (!isKeepableName(event.name)) {
        // The name itself never goes to the log.
        logger.warn({ kind: event.kind }, 'a name of the players log was not kept');
        return;
      }
      if (event.kind === 'joined') {
        await sessions.open({ name: event.name, joinedAt: event.at });
        return;
      }
      await sessions.close({ name: event.name, leftAt: event.at });
    },

    async endOpenVisits(at) {
      await sessions.closeOpenBefore(at);
    },
  };
}
