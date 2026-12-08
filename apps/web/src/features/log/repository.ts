import { createMockLogRepository } from './mock/repository';
import type { LogLine } from './types';

// What the Log screen needs from the server. The sample data and, later, the log stream (E13)
// both implement it, so connecting the real one changes this file and nothing on the screen.
export interface LogRepository {
  // The lines the server already wrote when the screen opened.
  readLines(): Promise<LogLine[]>;
  // The lines that arrive afterwards, one by one. Returns how to stop listening.
  subscribe(onLine: (line: LogLine) => void): () => void;
}

let shared: LogRepository | undefined;

// One repository for the whole screen, so the sample server keeps its state between visits.
export function getLogRepository(): LogRepository {
  shared ??= createMockLogRepository();
  return shared;
}
