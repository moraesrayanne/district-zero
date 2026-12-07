import { EventEmitter } from 'node:events';
import { type DzEvent } from '@dz/shared/events';

export type EventListener = (event: DzEvent) => void;

interface EventBusOptions {
  // A listener that throws must not stop the others nor the publisher; it ends up here.
  onListenerError?: (error: unknown) => void;
}

const CHANNEL = 'event';

// In-process port between the modules that publish events and whoever listens (the SSE
// endpoint, the activity log). Typed by DzEvent, so publishing an event that is not in the
// contract does not compile. An event nobody listens to is dropped.
export class EventBus {
  private readonly emitter = new EventEmitter();
  private readonly onListenerError: (error: unknown) => void;

  constructor({ onListenerError = () => undefined }: EventBusOptions = {}) {
    this.onListenerError = onListenerError;
    // One listener per open browser tab, so the default limit of 10 would only warn.
    this.emitter.setMaxListeners(0);
  }

  get subscriberCount(): number {
    return this.emitter.listenerCount(CHANNEL);
  }

  publish(event: DzEvent): void {
    this.emitter.emit(CHANNEL, event);
  }

  subscribe(listener: EventListener): () => void {
    const guarded = (event: DzEvent) => {
      try {
        listener(event);
      } catch (error) {
        this.onListenerError(error);
      }
    };
    this.emitter.on(CHANNEL, guarded);

    return () => {
      this.emitter.off(CHANNEL, guarded);
    };
  }
}
