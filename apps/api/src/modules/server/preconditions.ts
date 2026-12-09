import { type ServerStatus } from '@dz/shared';

export type PowerKind = 'start' | 'stop' | 'restart';

export type Precondition =
  | { ok: true }
  | { ok: false; code: 'CONTROLLER_UNAVAILABLE' | 'INVALID_SERVER_STATE'; status: ServerStatus };

const START_FROM: readonly ServerStatus[] = ['off', 'failed', 'problem'];
const STOP_FROM: readonly ServerStatus[] = ['on', 'starting', 'updating', 'failed', 'problem'];

// Undoing the last changes is offered only after a start that did not work (PRD 6.2.3). The
// container may be running (a start that hangs) or not: the plan stops it if needed.
export function checkRecoverPrecondition(status: ServerStatus): Precondition {
  if (status === 'offline') return { ok: false, code: 'CONTROLLER_UNAVAILABLE', status };
  if (status === 'failed') return { ok: true };
  return { ok: false, code: 'INVALID_SERVER_STATE', status };
}

// What the supervisor and the container say before an operation takes the slot. Without contact
// (`offline`) nothing is allowed: the dashboard does not know what it would be acting on.
export function checkPrecondition(
  kind: PowerKind,
  status: ServerStatus,
  containerRunning: boolean,
): Precondition {
  if (status === 'offline') return { ok: false, code: 'CONTROLLER_UNAVAILABLE', status };
  const allowed = {
    start: START_FROM.includes(status) && !containerRunning,
    stop: STOP_FROM.includes(status) && containerRunning,
    restart: status === 'on' && containerRunning,
  }[kind];
  if (allowed) return { ok: true };
  return { ok: false, code: 'INVALID_SERVER_STATE', status };
}
