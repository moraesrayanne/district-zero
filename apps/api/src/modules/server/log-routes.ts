import { type ServerResponse } from 'node:http';
import {
  SERVER_LOG_STREAMS_MAX,
  ServerLogQuery,
  type ServerLogLine,
  type ServerLogStatus,
} from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { logLevelOf, sanitizeLiveLogLine } from '../../core/log-markers';
import {
  SSE_HEADERS,
  SSE_HEARTBEAT_INTERVAL_MS,
  SSE_MAX_BUFFERED_BYTES,
  SSE_RETRY_MS,
} from '../../platform/events/sse';
import { type SessionsService } from '../auth';
import { type ControllerPort } from './ports';

export interface ServerLogRoutesDeps {
  controller: Pick<ControllerPort, 'getState' | 'logs'>;
  sessions: Pick<SessionsService, 'filterValid'>;
}

const frame = (event: 'line' | 'status', data: ServerLogLine | ServerLogStatus) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

interface OpenStream {
  sessionId: number;
  beat(): void;
  // Closes it and says why, for the log of the API (never the text of a line).
  stop(why: string): void;
}

// GET /api/server/log: the last lines of the log of the game and then the new ones, as SSE. It is
// its own stream, open only while the Log screen is, so the volume of the log never competes with
// the channel of state that every screen uses. Like that one, it has no `id:`: whoever connects
// again receives the last lines again and replaces what it had.
export function createServerLogRoutes({
  controller,
  sessions,
}: ServerLogRoutesDeps): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    const open = new Set<OpenStream>();
    // Counted before the first await, so two requests at the same time never both get the last
    // slot; it also covers the instant while the state of the container is being read.
    let reserved = 0;

    // The stream does not renew the session: one that ended (signed out in another tab, account
    // reset by the CLI) closes its stream at the next heartbeat.
    const closeEndedStreams = async () => {
      if (open.size === 0) return;
      try {
        const valid = await sessions.filterValid([...new Set([...open].map((s) => s.sessionId))]);
        for (const stream of [...open]) {
          if (!valid.has(stream.sessionId)) stream.stop('session ended');
        }
      } catch (error) {
        app.log.warn({ err: error }, 'could not check the sessions of the log streams');
      }
    };

    const heartbeat = setInterval(() => {
      for (const stream of open) stream.beat();
      void closeEndedStreams();
    }, SSE_HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    // preClose, not onClose: server.close() waits for these open streams to end.
    app.addHook('preClose', () => {
      clearInterval(heartbeat);
      for (const stream of [...open]) stream.stop('api shutting down');
    });

    app.get(
      '/api/server/log',
      {
        schema: { querystring: ServerLogQuery },
        config: { access: 'active', permission: 'admin' },
      },
      async (request, reply) => {
        // The protection has already refused a request without one.
        if (!request.session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
        if (reserved >= SERVER_LOG_STREAMS_MAX) {
          throw new AppError('LOG_STREAMS_LIMIT', 'Too many open log streams');
        }

        reserved += 1;
        let state;
        try {
          // Fails with CONTROLLER_UNAVAILABLE before any stream is opened.
          state = await controller.getState();
        } catch (error) {
          reserved -= 1;
          throw error;
        }

        const raw: ServerResponse = reply.raw;
        reply.hijack();
        raw.writeHead(200, SSE_HEADERS);
        raw.write(`retry: ${SSE_RETRY_MS}\n\n`);

        const iterator = controller
          .logs({ tail: request.query.tail, follow: true })
          [Symbol.asyncIterator]();
        let closed = false;
        let lines = 0;

        const stream: OpenStream = {
          sessionId: request.session.id,
          beat: () => void raw.write(': heartbeat\n\n'),
          stop(why) {
            if (closed) return;
            closed = true;
            reserved -= 1;
            open.delete(stream);
            // Abandoning the iterator cancels the request to the controller, which then has the
            // slot back.
            void Promise.resolve(iterator.return?.()).catch(() => undefined);
            request.log.debug({ streams: open.size, lines, why }, 'log stream closed');
            // Ending the response is not enough: the keep-alive socket would hold server.close().
            raw.end(() => raw.destroy());
          },
        };
        open.add(stream);
        raw.once('close', () => stream.stop('client closed'));
        // The error of the socket is followed by `close`; this only keeps it from being thrown.
        raw.on('error', (error) => request.log.debug({ err: error }, 'log stream failed'));
        request.log.debug({ streams: open.size }, 'log stream opened');

        const send = (event: 'line' | 'status', data: ServerLogLine | ServerLogStatus) => {
          const flushed = raw.write(frame(event, data));
          if (flushed || raw.writableLength <= SSE_MAX_BUFFERED_BYTES) return;
          // A client that does not read would make the buffer grow without limit; the browser
          // connects again and gets the last lines.
          request.log.warn('log stream client too slow; closing it');
          stream.stop('client too slow');
        };

        if (state.running) send('status', { serverRunning: true });

        try {
          while (!closed) {
            const next = await iterator.next();
            if (next.done || closed) break;
            lines += 1;
            send('line', {
              id: lines,
              at: next.value.at,
              stream: next.value.stream,
              level: logLevelOf(next.value.text, next.value.stream),
              text: sanitizeLiveLogLine(next.value.text),
            });
          }
          // The container stopped (or never ran): what is in the log is all there will be.
          if (!closed) send('status', { serverRunning: false });
          stream.stop('log ended');
        } catch {
          // Only the kind of failure: the log of the API never gets the text of a line.
          request.log.warn('the log stream of the controller failed');
          stream.stop('controller failed');
        }
      },
    );

    done();
  };
}
