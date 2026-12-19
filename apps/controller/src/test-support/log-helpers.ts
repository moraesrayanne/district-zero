import type { LogLine } from '@dz/shared/controller';

export function logLine(text: string): LogLine {
  return { stream: 'stdout', at: '2026-01-01T10:00:00.000Z', text };
}

export function emptyLines(): AsyncIterable<LogLine> {
  return {
    [Symbol.asyncIterator]: () => ({
      next: () => Promise.resolve({ done: true, value: undefined }),
    }),
  };
}

// Emits one line, then waits until the signal aborts, like `follow` on a quiet container.
export async function* followUntilAborted(
  signal: AbortSignal,
  text: string,
): AsyncGenerator<LogLine> {
  yield logLine(text);
  await new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}
