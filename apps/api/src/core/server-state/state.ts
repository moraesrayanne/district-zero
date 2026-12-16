import type { OperationKind, ServerState, ServerStatus, StartStep } from '@dz/shared';
import { NO_RESTART_STREAK } from './restart-loop';
import type { InternalState } from './types';

const STARTS_THE_SERVER: readonly OperationKind[] = ['start', 'restart', 'recover'];
// The steps of a plan from the moment the controller is told to start the game.
const ATTEMPT_STEPS: readonly string[] = ['controller_start', 'waiting_started'];
const POWER_KINDS: readonly OperationKind[] = ['start', 'stop', 'restart', 'recover'];

// The step each status shows when it starts, unless the transition says otherwise.
const DEFAULT_STEP: Partial<Record<ServerStatus, StartStep>> = {
  starting: 'init',
  updating: 'update',
  on: 'ready',
};

export function createInitialState(now: Date, simulated: boolean): InternalState {
  const at = now.toISOString();
  return {
    status: 'offline',
    statusSince: at,
    step: null,
    progress: null,
    operation: null,
    externalStart: false,
    incident: null,
    game: null,
    onlineSince: null,
    onlineSinceApprox: false,
    backup: { running: false, since: null },
    writes: { blocked: false },
    simulated,
    controller: 'unreachable',
    observedAt: at,
    container: null,
    resume: 'off',
    restartStreak: NO_RESTART_STREAK,
    mismatchReads: 0,
    outsideChanges: 0,
  };
}

export function toPublic(state: InternalState): ServerState {
  return {
    status: state.status,
    statusSince: state.statusSince,
    step: state.step,
    progress: state.progress,
    operation: state.operation,
    externalStart: state.externalStart,
    incident: state.incident,
    game: state.game,
    // Only while it is on: the moment the dashboard keeps through a lost contact is not shown then.
    onlineSince: state.status === 'on' ? state.onlineSince : null,
    onlineSinceApprox: state.status === 'on' && state.onlineSinceApprox,
    backup: state.backup,
    writes: state.writes,
    simulated: state.simulated,
    controller: state.controller,
    observedAt: state.observedAt,
  };
}

export function change(
  state: InternalState,
  now: Date,
  patch: Partial<InternalState>,
): InternalState {
  return { ...state, ...patch, observedAt: now.toISOString() };
}

// Whether the status is `on` and since when. Leaving `on` forgets it, except for `offline`: the
// server may still be on, and the moment is worth keeping for when the contact comes back.
function onlineFieldsFor(
  state: InternalState,
  status: ServerStatus,
  now: Date,
): Pick<InternalState, 'onlineSince' | 'onlineSinceApprox'> {
  if (status === 'offline' || status === state.status) {
    return { onlineSince: state.onlineSince, onlineSinceApprox: state.onlineSinceApprox };
  }
  if (status !== 'on') return { onlineSince: null, onlineSinceApprox: false };
  return { onlineSince: now.toISOString(), onlineSinceApprox: false };
}

// `statusSince` moves only when the status does: changing the step does not touch it.
export function enter(
  state: InternalState,
  status: ServerStatus,
  now: Date,
  patch: Partial<InternalState> = {},
): InternalState {
  const statusSince = status === state.status ? state.statusSince : now.toISOString();
  return change(state, now, {
    step: DEFAULT_STEP[status] ?? null,
    progress: null,
    ...onlineFieldsFor(state, status, now),
    ...patch,
    status,
    statusSince,
  });
}

export function startsTheServer(kind: OperationKind): boolean {
  return STARTS_THE_SERVER.includes(kind);
}

export function isPowerOperation(kind: OperationKind): boolean {
  return POWER_KINDS.includes(kind);
}

// Whether the operation already told the controller to start the game. Before that, a container
// that runs is not the dashboard's doing.
export function attemptBegan(step: string): boolean {
  return ATTEMPT_STEPS.includes(step);
}
