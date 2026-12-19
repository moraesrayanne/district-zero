import { http, HttpResponse } from 'msw';

// An open stream that stays quiet: enough for a screen that opens it without caring about events.
// A test that sends events, or breaks the connection, uses mockServerEvents() instead. It is a plain
// response because sse() needs the EventSource that setup.ts installs after the handlers are built.
export const eventsHandlers = [
  http.get('/api/events', () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('retry: 20\n\n'));
      },
    });
    return new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } });
  }),
];

// The live log of the Log screen: an open stream with no lines, so the screen sits on "Ao vivo".
// A test that is about the lines replaces EventSource with a hand-driven one.
export const serverLogHandlers = [
  http.get('/api/server/log', () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('retry: 20\n\n'));
      },
    });
    return new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } });
  }),
];
