import { type ServerResponse } from 'node:http';
import { type DzEvent } from '@dz/shared/events';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type SessionsService } from '../auth';

export const HEARTBEAT_INTERVAL_MS = 15_000;
export const MAX_STREAMS = 20;
export const MAX_BUFFERED_BYTES = 1024 * 1024;
const RETRY_MS = 3000;

const STREAM_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  // Tells proxies that honor it (nginx) not to hold the stream in a buffer.
  'X-Accel-Buffering': 'no',
};

export interface EventsDeps {
  events: EventBus;
  clock: Clock;
  sessions: Pick<SessionsService, 'filterValid'>;
}

// JSON.stringify never emits a raw line break, so the data field is always a single line.
const encode = (event: DzEvent) => `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;

// GET /api/events: one SSE stream with every event published on the bus, for an active session.
// Written straight to the raw response because a hijacked reply is all it takes. There is no `id:`
// on purpose: events are not replayed (ADR-0005), so a client that reconnects refetches its
// queries instead.
export function createEventsRoutes({
  events,
  clock,
  sessions,
}: EventsDeps): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    // Each open stream and the session that opened it.
    const streams = new Map<() => void, number>();

    // The stream does not renew the session, and a session can end while the stream is open:
    // someone signed out in another tab, or the CLI reset the account (another process). So every
    // heartbeat checks all the open streams in one query and closes the ones that no longer count.
    const closeEndedStreams = async () => {
      if (streams.size === 0) return;
      try {
        const valid = await sessions.filterValid([...new Set(streams.values())]);
        for (const [closeStream, sessionId] of [...streams]) {
          if (!valid.has(sessionId)) closeStream();
        }
      } catch (error) {
        app.log.warn({ err: error }, 'could not check the sessions of the event streams');
      }
    };

    // One timer for every connection: the heartbeat goes through the bus like any other event.
    const heartbeat = setInterval(() => {
      events.publish({ type: 'heartbeat', data: { at: clock.now().toISOString() } });
      void closeEndedStreams();
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    // preClose, not onClose: onClose only runs after server.close() resolves, which waits for
    // these open streams to end.
    app.addHook('preClose', () => {
      clearInterval(heartbeat);
      for (const closeStream of [...streams.keys()]) closeStream();
    });

    app.get('/api/events', { config: { access: 'active' } }, (request, reply) => {
      // The protection has already refused a request without one; this keeps the stream closed to
      // an app that was built without it.
      if (!request.session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
      const sessionId = request.session.id;

      if (streams.size >= MAX_STREAMS) {
        throw new AppError('RATE_LIMITED', 'Too many open event streams');
      }

      reply.hijack();
      const raw: ServerResponse = reply.raw;
      raw.writeHead(200, STREAM_HEADERS);
      raw.write(`retry: ${RETRY_MS}\n\n`);

      const unsubscribe = events.subscribe((event) => {
        const flushed = raw.write(encode(event));
        if (flushed || raw.writableLength <= MAX_BUFFERED_BYTES) return;

        // A client that does not read would make this buffer grow without limit; the browser
        // reconnects and refetches.
        request.log.warn('event stream client too slow; closing it');
        raw.destroy();
      });

      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        unsubscribe();
        streams.delete(closeStream);
        request.log.debug({ streams: streams.size }, 'event stream closed');
      };
      const closeStream = () => {
        release();
        // Ending the response is not enough: the keep-alive socket would stay open and hold up
        // server.close() until its timeout.
        raw.end(() => raw.destroy());
      };

      streams.set(closeStream, sessionId);
      raw.once('close', release);
      // The socket error (a reset, for instance) is followed by `close`; this only keeps it from
      // being thrown as an unhandled event.
      raw.on('error', (error) => request.log.debug({ err: error }, 'event stream failed'));
      request.log.debug({ streams: streams.size }, 'event stream opened');
    });

    done();
  };
}
