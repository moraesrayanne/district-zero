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
