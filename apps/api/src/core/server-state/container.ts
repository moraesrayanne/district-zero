import { NO_RESTART_STREAK, RESTART_LOOP_LIMIT } from './restart-loop';
import { change, enter, attemptBegan, startsTheServer } from './state';
import { START_TIMEOUT_MIN } from './start-timeout';
import type { InternalState, ObservedContainer, ServerEvent } from './types';

type ContainerObserved = Extract<ServerEvent, { type: 'container.observed' }>;

// Readings in a row (about 6 s) in which the status and the container do not fit together before
// the status gives way to the container: "Desligando" with the container running, "Ligado" with
// it stopped. Nothing here waits for the time limit of an operation.
export const RECONCILE_AFTER_READS = 3;
// The same for a start of the dashboard whose container never came up. Longer, because the
// controller may still be starting it when the readings begin.
export const STALLED_START_AFTER_READS = 10;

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

  const operation = state.operation;
  if (operation !== null) {
    // It was stopped and started again between two readings: the stop did not end in "off". The
    // game is loading again, and the executor ends the operation (CHANGED_OUTSIDE).
    if (state.status === 'stopping') return enter(state, 'starting', now);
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

// The restarts the restart policy of Docker made, counted from the restart count. A start that is
// not one of them (a new container, a restart count that went down, a start from outside) begins
// the count again, and so does anything that is not waiting for the game: off, stopping.
function countRestarts(
  after: InternalState,
  previous: ObservedContainer | null,
  current: ObservedContainer,
): InternalState['restartStreak'] {
  if (after.status === 'off' || after.status === 'stopping') return NO_RESTART_STREAK;
  if (previous === null) return after.restartStreak;

  const restarts = current.restartCount - previous.restartCount;
  if (restarts <= 0) return current.running ? NO_RESTART_STREAK : after.restartStreak;
  return {
    count: after.restartStreak.count + restarts,
    since: after.restartStreak.since ?? previous.startedAt,
  };
}

// The game keeps dying before SERVER STARTED and Docker keeps bringing it back: "Falhou ao ligar"
// instead of an endless "Ligando". Once declared it stays, even though each new run looks like a
// start, until the game reaches SERVER STARTED or someone starts it (E5-08 covers the rest).
function trackRestarts(
  before: InternalState,
  next: InternalState,
  previous: ObservedContainer | null,
  current: ObservedContainer,
  now: Date,
): InternalState {
  const restartStreak = countRestarts(next, previous, current);
  if (restartStreak.count < RESTART_LOOP_LIMIT) {
    if (restartStreak === next.restartStreak) return next;
    return { ...next, restartStreak };
  }
  if (before.status === 'failed') {
    return change(before, now, { restartStreak, container: current });
  }
  return enter(next, 'failed', now, { restartStreak, incident: null });
}

// How many readings in a row the status may disagree with the container before it is corrected;
// null when they agree or when something is still under way that has its own limit.
function readsBeforeCorrecting(state: InternalState, current: ObservedContainer): number | null {
  const { status, operation } = state;
  if (status === 'offline') return null;
  const loading = status === 'starting' || status === 'updating';
  if (operation === null) {
    if (current.running) {
      // "Com problema" after a stop that ran out of time: the container is still up and nothing
      // else will take the status out of it.
      if (status === 'stopping' || status === 'off' || status === 'problem') {
        return RECONCILE_AFTER_READS;
      }
      return null;
    }
    if (loading || status === 'on') return RECONCILE_AFTER_READS;
    return null;
  }
  if (current.running || !loading) return null;
  if (!startsTheServer(operation.kind) || !attemptBegan(operation.step)) return null;
  return STALLED_START_AFTER_READS;
}

function isOlderThanTheStartLimit(startedAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(startedAt) > START_TIMEOUT_MIN * 60_000;
}

// The container wins: the status is worked out again from it.
function correct(state: InternalState, current: ObservedContainer, now: Date): InternalState {
  const settled = { mismatchReads: 0, restartStreak: NO_RESTART_STREAK };
  // A start of the dashboard whose container never came up.
  if (state.operation !== null) return enter(state, 'failed', now, settled);

  const outside = {
    ...settled,
    incident: null,
    externalStart: false,
    outsideChanges: state.outsideChanges + 1,
  };
  if (!current.running) return enter(state, 'off', now, outside);
  // A game up for longer than a start takes already said SERVER STARTED, and that line may be too
  // far back in the log to be read again: the same approximation as after a restart of the API.
  if (current.startedAt !== null && isOlderThanTheStartLimit(current.startedAt, now)) {
    const since = { onlineSince: current.startedAt, onlineSinceApprox: true };
    return enter(state, 'on', now, { ...outside, ...since });
  }
  return enter(state, 'starting', now, outside);
}

function reconcile(state: InternalState, current: ObservedContainer, now: Date): InternalState {
  const limit = readsBeforeCorrecting(state, current);
  if (limit === null) {
    if (state.mismatchReads === 0) return state;
    return { ...state, mismatchReads: 0 };
  }
  const reads = state.mismatchReads + 1;
  if (reads < limit) return { ...state, mismatchReads: reads };
  return correct(state, current, now);
}

function observe(state: InternalState, current: ObservedContainer, now: Date): InternalState {
  if (state.status !== 'offline' && isSame(state.container, current)) return state;

  // After a lost contact the status is worked out again from the one before it.
  const lostContact = state.status === 'offline';
  const base: InternalState = lostContact
    ? { ...state, status: state.resume, controller: 'ok' }
    : state;
  const next = current.running
    ? onRunning(base, state.container, current, now)
    : onStopped(base, state.container, now);
  const settled = change(trackRestarts(base, next, state.container, current, now), now, {
    container: current,
  });
  if (!lostContact) return settled;
  return { ...settled, statusSince: now.toISOString() };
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
  return reconcile(observe(state, current, now), current, now);
}
