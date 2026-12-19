// What the players service needs from the outside, as interfaces (ADR-0002).

// The container, as the supervisor knows it.
export type GameRun =
  | {
      kind: 'running';
      startedAt: Date;
      loading: boolean;
      // The game said SERVER STARTED in this run: it is up, so a missing players file only means
      // that nobody has joined yet.
      ready: boolean;
    }
  | { kind: 'stopped' }
  | { kind: 'unknown' };

export interface GameRunInfo {
  current(): GameRun;
}

export type UserLogRead =
  | { kind: 'missing' }
  | { kind: 'unreadable' }
  | {
      kind: 'read';
      // The source started over (a new file, or one smaller than before): what was known is void.
      restarted: boolean;
      // Whole lines only; the one the game is still writing waits for the next read.
      text: string;
      // The source stopped at a size limit and there is more to read right now.
      more: boolean;
    };

// The current *_user.txt of the game, read a piece at a time and never written.
export interface UserLogSource {
  read(): Promise<UserLogRead>;
  // The next read starts from the beginning of the file.
  forget(): void;
}

// A join or a leave read from the log, with the time the log wrote. The SteamID of the line pairs
// the two inside the service and is not part of this: the sink only ever gets a name and a time.
export interface PresenceEvent {
  kind: 'joined' | 'left';
  name: string;
  at: Date;
}

// Whoever keeps the history of the visits. It hears each event of the log, in the order of the
// file, and may hear the same one again after a restart: it has to be repeatable.
export interface PresenceSink {
  record(event: PresenceEvent): Promise<void>;
  // The game started or stopped: the visits that began before `at` and have no leave in the log
  // (a crash, or a stop that wrote nothing) end there.
  endOpenVisits(at: Date): Promise<void>;
}
