import type { OperationKind } from '@dz/shared';
import { NO_RESTART_STREAK } from './restart-loop';
import { attemptBegan, change, enter, isPowerOperation, startsTheServer } from './state';
import type { InternalState, ServerEvent } from './types';

type OperationStarted = Extract<ServerEvent, { type: 'operation.started' }>;

const STOPPABLE = ['on', 'starting', 'updating', 'failed', 'problem'];

function isContainerRunning(state: InternalState): boolean {
  return state.container?.running === true;
}

// A stop (alone or in a restart) that finds the container already stopped has nothing to wait for:
// the status follows the container, or the executor would wait for an "off" that never comes.
function isAlreadyStopped(state: InternalState, kind: OperationKind): boolean {
  if (kind !== 'stop' && kind !== 'restart') return false;
  return state.container?.running === false && STOPPABLE.includes(state.status);
}

export function onOperationStarted(
  state: InternalState,
  event: OperationStarted,
  now: Date,
): InternalState {
  const operation = {
    id: event.id,
    kind: event.kind,
    step: event.step,
    requestedBy: event.requestedBy,
    startedAt: now.toISOString(),
  };
  if (event.adopted === true || !isPowerOperation(event.kind)) {
    return change(state, now, { operation });
  }
  // A new power operation closes the previous incident and the "started outside" notice.
  const cleared = {
    operation,
    incident: null,
    externalStart: false,
    restartStreak: NO_RESTART_STREAK,
  };
  if (state.status === 'offline') return change(state, now, cleared);

  if (event.kind === 'start') {
    if (state.status !== 'off' && state.status !== 'failed' && state.status !== 'problem') {
      return change(state, now, cleared);
    }
    return enter(state, 'starting', now, cleared);
  }
  // `recover` starts with its stop steps: the steps decide, as they do for the restart.
  if (event.kind === 'recover') return change(state, now, cleared);
  if (isAlreadyStopped(state, event.kind)) return enter(state, 'off', now, cleared);
  if (!STOPPABLE.includes(state.status) || !isContainerRunning(state)) {
    return change(state, now, cleared);
  }
  return enter(state, 'stopping', now, cleared);
}

export function onOperationStep(state: InternalState, step: string, now: Date): InternalState {
  const operation = state.operation;
  if (operation === null) return state;
  const next = change(state, now, { operation: { ...operation, step } });
  if (state.status === 'offline') return next;

  if (step === 'controller_stop') {
    if (!STOPPABLE.includes(state.status) || !isContainerRunning(state)) return next;
    return enter(next, 'stopping', now);
  }
  if (step !== 'controller_start') return next;
  if (state.status !== 'off' && state.status !== 'failed' && state.status !== 'problem') {
    return next;
  }
  return enter(next, 'starting', now);
}

export function onOperationFinished(state: InternalState, ok: boolean, now: Date): InternalState {
  const operation = state.operation;
  if (operation === null) return state;
  const closed = change(state, now, { operation: null });
  if (ok || state.status === 'offline') return closed;

  const loading = state.status === 'starting' || state.status === 'updating';
  // A running container before the dashboard told the controller to start it was started by
  // someone else (the plan ended in the stop phase): the status already follows it.
  if (loading && isContainerRunning(state) && !attemptBegan(operation.step)) return closed;
  // The plan failed before the status caught up with it.
  if (startsTheServer(operation.kind) && loading) return enter(closed, 'failed', now);
  if (state.status !== 'stopping') return closed;
  if (!isContainerRunning(state)) return enter(closed, 'off', now);
  return enter(closed, 'problem', now);
}
