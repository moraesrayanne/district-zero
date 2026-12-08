import type { ActivityRepository } from '../repository';
import type { ActivityDay, ActivityEntry, ActivityFilter, ActivityView } from '../types';

import { SAMPLE_AUTHORS, SAMPLE_DAYS } from './data';

const LATENCY_MS = 120;

function matches({ author, kinds }: ActivityFilter, entry: ActivityEntry): boolean {
  const byAuthor =
    author === 'all' ||
    (entry.author.kind === 'system' ? author === 'system' : String(entry.author.id) === author);
  return byAuthor && (kinds.length === 0 || kinds.includes(entry.kind));
}

// The sample server of the Atividade screen: it filters a fixed week and nothing else.
export class MockActivityRepository implements ActivityRepository {
  private empty = false;
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  list(filter: ActivityFilter): Promise<ActivityView> {
    return this.settle(() => {
      const source: ActivityDay[] = this.empty ? [] : SAMPLE_DAYS;
      const days = source
        .map((day) => ({ ...day, entries: day.entries.filter((entry) => matches(filter, entry)) }))
        .filter((day) => day.entries.length > 0);
      const total = source.reduce((sum, day) => sum + day.entries.length, 0);
      return { authors: SAMPLE_AUTHORS, days, total };
    });
  }

  // Development tools: not part of the repository contract.

  setEmpty(empty: boolean) {
    this.empty = empty;
  }

  // Makes the next reads wait, so the skeleton of the loading state can be seen.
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
    this.empty = false;
  }

  private async settle<T>(read: () => T): Promise<T> {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    await this.gate;
    return read();
  }
}

export function createMockActivityRepository(): MockActivityRepository {
  return new MockActivityRepository();
}
