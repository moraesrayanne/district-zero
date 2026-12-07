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
