import type { LogRepository } from '../repository';
import type { LogLine } from '../types';

import { BASE_LINES, LIVE_POOL } from './data';

const LATENCY_MS = 120;
const TICK_MS = 1400;
// The last line of the base is at 20:38:03; the live ones start a few seconds after it.
const FIRST_LIVE_SECOND = 20 * 3600 + 40 * 60 + 38;
const STEP_SECONDS = 7;

function clock(secondOfDay: number): string {
  const hours = Math.floor(secondOfDay / 3600) % 24;
  const minutes = Math.floor(secondOfDay / 60) % 60;
  return [hours, minutes, secondOfDay % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

// The sample server of the Log screen: the lines of a start, then one new line every tick.
export class MockLogRepository implements LogRepository {
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  async readLines(): Promise<LogLine[]> {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    await this.gate;
    return BASE_LINES.map(([time, level, message], index) => ({
      id: `base-${index}`,
      time,
      level,
      message,
    }));
  }

  subscribe(onLine: (line: LogLine) => void): () => void {
    let count = 0;
    const timer = setInterval(() => {
      const entry = LIVE_POOL[count % LIVE_POOL.length];
      if (!entry) return;
      const [level, message] = entry;
      onLine({
        id: `live-${count}`,
        time: clock(FIRST_LIVE_SECOND + count * STEP_SECONDS),
        level,
        message,
      });
      count += 1;
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }

  // Development tools: not part of the repository contract.

  // Makes the next read wait, so the skeleton of the loading state can be seen.
  hold() {
    this.gate = new Promise((resolve) => {
      this.releaseGate = resolve;
    });
  }

  release() {
    this.releaseGate?.();
    this.gate = null;
    this.releaseGate = null;
  }

  reset() {
    this.release();
  }
}

export function createMockLogRepository(): MockLogRepository {
  return new MockLogRepository();
}
