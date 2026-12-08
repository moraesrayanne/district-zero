import type { OperationKind, ServerState, ServerStatus, StartStep } from '@dz/shared';
import type { InternalState } from './types';

const STARTS_THE_SERVER: readonly OperationKind[] = ['start', 'restart', 'recover'];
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
    backup: { running: false, since: null },
    writes: { blocked: false },
    simulated,
    controller: 'unreachable',
    observedAt: at,
    container: null,
    resume: 'off',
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
