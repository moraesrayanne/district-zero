import { onContainerObserved } from './container';
import { onLogMarker } from './markers';
import { onOperationFinished, onOperationStarted, onOperationStep } from './operations';
import { change, enter } from './state';
import type { InternalState, ServerEvent } from './types';

function onControllerUnreachable(state: InternalState, now: Date): InternalState {
  if (state.status === 'offline') {
    if (state.controller === 'unreachable') return state;
    return change(state, now, { controller: 'unreachable' });
  }
  return enter(state, 'offline', now, {
    step: state.step,
    progress: state.progress,
    controller: 'unreachable',
    resume: state.status,
  });
}

function onStartTimedOut(state: InternalState, now: Date): InternalState {
  if (state.status !== 'starting' && state.status !== 'updating') return state;
  return enter(state, 'failed', now);
}

// An event that makes no sense in the current state returns the same object: nothing changes, so
// there is nothing to publish. While there is no contact (`offline`) the log and the timer say
// nothing about the game, so only the observation and the side fields move.
export function nextState(state: InternalState, event: ServerEvent, now: Date): InternalState {
  switch (event.type) {
    case 'container.observed':
      return onContainerObserved(state, event, now);
    case 'log.marker':
      if (state.status === 'offline') return state;
      return onLogMarker(state, event.marker, now, event.at);
    case 'game.changed':
      if (JSON.stringify(state.game) === JSON.stringify(event.game)) return state;
      return change(state, now, { game: event.game });
    case 'operation.started':
      return onOperationStarted(state, event, now);
    case 'operation.step':
      return onOperationStep(state, event.step, now);
    case 'operation.finished':
      return onOperationFinished(state, event.ok, now);
    case 'start.timed_out':
      if (state.status === 'offline') return state;
      return onStartTimedOut(state, now);
    case 'controller.unreachable':
      return onControllerUnreachable(state, now);
    case 'backup.changed': {
      const since = event.running ? event.since : null;
      if (state.backup.running === event.running && state.backup.since === since) return state;
      return change(state, now, { backup: { running: event.running, since } });
    }
    case 'writes.checked':
      if (event.result.ok) return change(state, now, { writes: { blocked: false } });
      return change(state, now, {
        writes: { blocked: true, reasons: event.result.failures },
      });
  }
}
