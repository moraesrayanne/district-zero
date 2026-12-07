import { DzEvent, type DzEventType } from '@dz/shared/events';

export type ConnectionStatus = 'connecting' | 'online' | 'offline';

// The API sends a heartbeat every 15 s, so three missed ones mean the connection is dead.
export const SILENCE_TIMEOUT_MS = 45_000;
export const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000] as const;

// What the client needs from an EventSource, so a test can pass a fake one.
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: Event) => void): void;
  close(): void;
}
export type EventSourceConstructor = new (url: string) => EventSourceLike;

export interface EventStreamOptions {
  url?: string;
  onEvent: (event: DzEvent) => void;
  onStatus: (status: ConnectionStatus) => void;
  EventSourceImpl?: EventSourceConstructor;
}

export interface EventStream {
  close(): void;
}

const EVENT_SOURCE_CLOSED = 2;

// The wire format is `event: <type>`, so each type needs its own listener.
const EVENT_TYPES: readonly DzEventType[] = DzEvent.options.map(
  (option) => option.shape.type.value,
);

function warn(message: string, detail?: unknown) {
  if (!import.meta.env.DEV) return;
  console.warn(`[events] ${message}`, detail);
}

export function createEventStream({
  url = '/api/events',
  onEvent,
  onStatus,
  EventSourceImpl = EventSource,
}: EventStreamOptions): EventStream {
  let source: EventSourceLike | undefined;
  let status: ConnectionStatus | undefined;
  let attempt = 0;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (next: ConnectionStatus) => {
    if (next === status) return;
    status = next;
    onStatus(next);
  };

  const receive = (type: DzEventType, raw: string) => {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      warn(`ignored "${type}": the data is not JSON`, raw);
      return;
    }
    const parsed = DzEvent.safeParse({ type, data });
    if (!parsed.success) {
      warn(`ignored "${type}": it does not match the contract`, parsed.error.message);
      return;
    }
    onEvent(parsed.data);
  };

  // A connection that died without an error is invisible to EventSource: only silence gives it away.
  const armSilenceTimer = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      setStatus('offline');
      connect();
    }, SILENCE_TIMEOUT_MS);
  };

  const scheduleReconnect = () => {
    const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)];
    attempt += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, delay);
  };

  function connect() {
    clearTimeout(retryTimer);
    source?.close();

    const current = new EventSourceImpl(url);
    source = current;
    armSilenceTimer();

    current.addEventListener('open', () => {
      attempt = 0;
      armSilenceTimer();
      setStatus('online');
    });
    current.addEventListener('error', () => {
      setStatus('offline');
      // While it is still CONNECTING the browser retries by itself, using the API's `retry`. A
      // CLOSED one (an HTTP error, for instance) is never retried by the browser.
      if (current.readyState === EVENT_SOURCE_CLOSED) scheduleReconnect();
    });
    for (const type of EVENT_TYPES) {
      current.addEventListener(type, (event) => {
        armSilenceTimer();
        receive(type, (event as MessageEvent<string>).data);
      });
    }
  }

  // Phones drop connections of tabs in the background; do not make the person wait for the backoff.
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible' || status !== 'offline') return;
    connect();
  };

  setStatus('connecting');
  connect();
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    close() {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearTimeout(silenceTimer);
      clearTimeout(retryTimer);
      source?.close();
    },
  };
}
