import type { Author, OperationKind, SelfCheckResult, ServerState, ServerStatus } from '@dz/shared';
import type { LogMarker } from '../log-markers';

// What the controller saw the last time it looked at the container.
export interface ObservedContainer {
  running: boolean;
  startedAt: string | null;
  restartCount: number;
}

// The restarts the restart policy made since the game last reached SERVER STARTED (or since
// someone started it): `since` is when the run that died first had started, the point from which
// the log of the loop is read.
export interface RestartStreak {
  count: number;
  since: string | null;
}

// The public state plus what the function needs to remember between two events.
export type InternalState = ServerState & {
  container: ObservedContainer | null;
  // The status before the dashboard lost contact: the next observation starts from it.
  resume: Exclude<ServerStatus, 'offline'>;
  restartStreak: RestartStreak;
  // Readings in a row in which the status and the container did not fit together.
  mismatchReads: number;
  // How many times the status corrected itself because the container was changed outside the
  // dashboard; the supervisor writes each one in the activity.
  outsideChanges: number;
};

export type ServerEvent =
  | ({ type: 'container.observed'; exitCode: number | null } & ObservedContainer)
  // `at` is the instant of the line in the log: a line read again later still says when it was.
  | { type: 'log.marker'; marker: LogMarker; at?: string }
  | { type: 'game.changed'; game: ServerState['game'] }
  | {
      type: 'operation.started';
      id: number;
      kind: OperationKind;
      // The first step of the plan, so an operation never exists without one.
      step: string;
      requestedBy: Author;
      // The supervisor found the operation already running when it started (the API restarted in
      // the middle of it): it only shows it, the status keeps what was observed.
      adopted?: boolean;
    }
  | { type: 'operation.step'; step: string }
  | { type: 'operation.finished'; ok: boolean }
  | { type: 'start.timed_out' }
  | { type: 'controller.unreachable' }
  | { type: 'backup.changed'; running: boolean; since: string | null }
  | { type: 'writes.checked'; result: SelfCheckResult };
