import { ErrorResponse, ServerLogLine, ServerLogStatus, SERVER_LOG_TAIL_DEFAULT } from '@dz/shared';

import type { EventSourceConstructor, EventSourceLike } from '@/shared/api/events';

import type { LogConnection } from './types';

export const LOG_URL = `/api/server/log?tail=${SERVER_LOG_TAIL_DEFAULT}`;
// The API sends a heartbeat every 15 s, so three missed ones mean the connection is dead.
export const SILENCE_TIMEOUT_MS = 45_000;
export const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000] as const;
// With the server off the API closes the stream after the last lines; this is how often the
// screen looks again to see whether it came back.
export const OFF_RETRY_MS = 15_000;

const EVENT_SOURCE_CLOSED = 2;

export interface LogStreamHandlers {
  // A connection opened: the lines that come next replace the ones of the last connection.
  onOpen(): void;
  onLine(line: ServerLogLine): void;
  onRunning(running: boolean): void;
  onConnection(connection: LogConnection): void;
}

export interface LogStreamOptions {
  url?: string;
  EventSourceImpl?: EventSourceConstructor;
  fetchImpl?: typeof fetch;
}

export interface LogStream {
  // Closes the connection and every timer: the API then cancels the stream of the controller.
  close(): void;
  // Opens it again at once (after a refusal for too many streams).
  reconnect(): void;
}

function parse<T>(
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  raw: string,
) {
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function createLogStream(
  handlers: LogStreamHandlers,
  {
    url = LOG_URL,
    EventSourceImpl = EventSource,
    fetchImpl = (...args) => fetch(...args),
  }: LogStreamOptions = {},
): LogStream {
  let source: EventSourceLike | undefined;
  let attempt = 0;
  let closed = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let probe: AbortController | undefined;

  const armSilenceTimer = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      handlers.onConnection('reconnecting');
      connect();
    }, SILENCE_TIMEOUT_MS);
  };

  const scheduleReconnect = (delay?: number) => {
    const wait = delay ?? RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)];
    attempt += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, wait);
  };

  // EventSource does not tell the status of a refused connection. Only a 429 changes what the
  // screen says (and must not be retried in a loop), so one request finds out; it is cut as soon as
  // the headers arrive, in case the stream opens this time.
  async function findOutWhyItClosed() {
    probe?.abort();
    const controller = new AbortController();
    probe = controller;
    try {
      const response = await fetchImpl(url, { signal: controller.signal });
      const status = response.status;
      const body: unknown =
        status === 429 ? await response.json().catch(() => undefined) : undefined;
      controller.abort();
      if (closed) return;
      if (status === 429 && ErrorResponse.safeParse(body).data?.code === 'LOG_STREAMS_LIMIT') {
        handlers.onConnection('limit');
        return;
      }
    } catch {
      if (closed) return;
    }
    scheduleReconnect();
  }

  function connect() {
    if (closed) return;
    clearTimeout(retryTimer);
    source?.close();

    const current = new EventSourceImpl(url);
    source = current;
    armSilenceTimer();

    current.addEventListener('open', () => {
      attempt = 0;
      armSilenceTimer();
      handlers.onConnection('online');
      handlers.onOpen();
    });
    current.addEventListener('line', (event) => {
      armSilenceTimer();
      const line = parse<ServerLogLine>(ServerLogLine, (event as MessageEvent<string>).data);
      if (line) handlers.onLine(line);
    });
    current.addEventListener('status', (event) => {
      armSilenceTimer();
      const status = parse<ServerLogStatus>(ServerLogStatus, (event as MessageEvent<string>).data);
      if (!status) return;
      handlers.onRunning(status.serverRunning);
      if (status.serverRunning) return;
      // The API closes the stream after this; closing here keeps the browser from reopening it
      // every 3 s, and a slower look takes its place.
      clearTimeout(silenceTimer);
      current.close();
      scheduleReconnect(OFF_RETRY_MS);
    });
    current.addEventListener('error', () => {
      if (current !== source) return;
      handlers.onConnection('reconnecting');
      // While it is CONNECTING the browser retries by itself, with the delay the API announced.
      if (current.readyState !== EVENT_SOURCE_CLOSED) return;
      // Nothing more will come from this connection: the silence timer would only reopen it behind
      // the back of the decision taken below.
      clearTimeout(silenceTimer);
      void findOutWhyItClosed();
    });
  }

  handlers.onConnection('connecting');
  connect();

  return {
    close() {
      closed = true;
      clearTimeout(silenceTimer);
      clearTimeout(retryTimer);
      probe?.abort();
      source?.close();
    },
    reconnect() {
      attempt = 0;
      handlers.onConnection('connecting');
      connect();
    },
  };
}
