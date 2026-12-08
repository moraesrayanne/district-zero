import { change, enter, startsTheServer } from './state';
import type { InternalState, ObservedContainer, ServerEvent } from './types';

type ContainerObserved = Extract<ServerEvent, { type: 'container.observed' }>;

function isSame(previous: ObservedContainer | null, current: ObservedContainer): boolean {
  if (previous === null) return false;
  return (
    previous.running === current.running &&
    previous.startedAt === current.startedAt &&
    previous.restartCount === current.restartCount
  );
}

// The container stopped. Only one that was seen running can have "died": a stopped container seen
// twice is the same news.
function onStopped(
  state: InternalState,
  previous: ObservedContainer | null,
  now: Date,
): InternalState {
  if (state.status === 'stopping') return enter(state, 'off', now);
  if (previous?.running !== true) return state;
  if (state.status !== 'on' && state.status !== 'starting' && state.status !== 'updating') {
    return state;
  }

  const operation = state.operation;
  if (operation === null) {
    const incident = { kind: 'unexpected_stop', at: now.toISOString() } as const;
    return enter(state, 'problem', now, { incident });
  }
  // Stopping the container is part of stopping and restarting: it is never "Com problema".
  if (state.status !== 'on' && startsTheServer(operation.kind)) return enter(state, 'failed', now);
  return enter(state, 'off', now);
}

function onStarted(state: InternalState, now: Date): InternalState {
  if (state.status === 'off') {
    if (state.operation !== null) return enter(state, 'starting', now);
    return enter(state, 'starting', now, { externalStart: true });
  }
  if (state.status !== 'failed' && state.status !== 'problem') return state;
  if (state.operation !== null) return enter(state, 'starting', now);
  const incident = { kind: 'unexpected_restart', at: now.toISOString() } as const;
  return enter(state, 'starting', now, { incident });
}

// A container that was running and has a new start time or restart count was started again.
function onRestartedWhileRunning(state: InternalState, now: Date): InternalState {
  if (state.status === 'off') return onStarted(state, now);
  if (state.status === 'stopping') return state;

  const operation = state.operation;
  if (operation !== null) {
    const waitingToStart = state.status === 'starting' || state.status === 'updating';
    if (waitingToStart && startsTheServer(operation.kind)) return enter(state, 'failed', now);
    return state;
  }
  const incident = { kind: 'unexpected_restart', at: now.toISOString() } as const;
  return enter(state, 'starting', now, { incident });
}

function onRunning(
  state: InternalState,
  previous: ObservedContainer | null,
  current: ObservedContainer,
  now: Date,
): InternalState {
  if (previous === null || !previous.running) return onStarted(state, now);
  const restarted =
    previous.startedAt !== current.startedAt || previous.restartCount !== current.restartCount;
  if (!restarted) return state;
  return onRestartedWhileRunning(state, now);
}

export function onContainerObserved(
  state: InternalState,
  event: ContainerObserved,
  now: Date,
): InternalState {
  const current: ObservedContainer = {
    running: event.running,
    startedAt: event.startedAt,
    restartCount: event.restartCount,
  };
  if (state.status !== 'offline' && isSame(state.container, current)) return state;

  // After a lost contact the status is worked out again from the one before it.
  const lostContact = state.status === 'offline';
  const base: InternalState = lostContact
    ? { ...state, status: state.resume, controller: 'ok' }
    : state;
  const next = current.running
    ? onRunning(base, state.container, current, now)
    : onStopped(base, state.container, now);
  const settled = change(next, now, { container: current });
  if (!lostContact) return settled;
  return { ...settled, statusSince: now.toISOString() };
}
