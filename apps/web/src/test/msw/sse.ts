import type { DzEvent } from '@dz/shared/events';
import { http, HttpResponse, sse, type PathParams, type ServerSentEventResolverExtras } from 'msw';

import { server } from './server';

type EventMap = { [Type in DzEvent['type']]: Extract<DzEvent, { type: Type }>['data'] };
type Client = ServerSentEventResolverExtras<EventMap, PathParams>['client'];

export interface MockServerEvents {
  // Pushes an event to every open connection. Fails when there is none, so a test that sends too
  // early does not pass without anyone receiving the event.
  send(event: DzEvent): void;
  // Breaks the open connections and refuses new ones, like a network that went away.
  drop(): void;
  // Accepts connections again; the client reconnects on its own.
  restore(): void;
  // Resolves when a client has connected.
  waitForConnection(): Promise<void>;
  readonly connections: number;
}

interface Options {
  url?: string;
  // Tells the client how long to wait before reconnecting, so reconnection tests do not wait the
  // second that EventSource uses by default.
  retryMs?: number;
}

export function mockServerEvents({ url = '/api/events', retryMs = 20 }: Options = {}) {
  const clients = new Set<Client>();
  let online = true;
  const waiting: (() => void)[] = [];

  server.use(
    // Declines (returns nothing) while online, so the SSE handler below answers.
    http.get(url, () => (online ? undefined : HttpResponse.error())),
    sse<EventMap>(url, ({ client, request }) => {
      clients.add(client);
      request.signal.addEventListener('abort', () => clients.delete(client));
      client.send({ retry: retryMs });
      for (const resolve of waiting.splice(0)) resolve();
    }),
  );

  const stream: MockServerEvents = {
    send(event) {
      if (clients.size === 0) {
        throw new Error(
          'mockServerEvents().send() found no open connection: await waitForConnection()',
        );
      }
      // TypeScript cannot correlate event.type with event.data across the union.
      const message = { event: event.type, data: event.data } as Parameters<Client['send']>[0];
      for (const client of clients) client.send(message);
    },
    drop() {
      online = false;
      for (const client of clients) client.error();
      clients.clear();
    },
    restore() {
      online = true;
    },
    waitForConnection() {
      if (clients.size > 0) return Promise.resolve();
      return new Promise((resolve) => waiting.push(resolve));
    },
    get connections() {
      return clients.size;
    },
  };
  return stream;
}
