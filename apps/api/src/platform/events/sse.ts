export const SSE_HEARTBEAT_INTERVAL_MS = 15_000;
// What a client that does not read may leave pending before the connection is cut.
export const SSE_MAX_BUFFERED_BYTES = 1024 * 1024;
export const SSE_RETRY_MS = 3000;

export const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  // Tells proxies that honor it (nginx) not to hold the stream in a buffer.
  'X-Accel-Buffering': 'no',
};
