import type { WorldRepository } from '../repository';
import type { SettingValue, WorldCatalog, WorldConflict } from '../types';

import { SAMPLE_ADMINISTRATORS, SAMPLE_CONFLICT, sampleCategories } from './data';

const LATENCY_MS = 120;

// The sample server of the Mundo screen: the saved values live in memory. A conflict is Jack
// having saved an option after the page was opened; the dev picker turns it on.
export class MockWorldRepository implements WorldRepository {
  private saved: Record<string, SettingValue> = {};
  private conflicts: WorldConflict[] = [];
  private failing = false;
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  getCatalog(): Promise<WorldCatalog> {
    return this.settle(() => {
      if (this.failing) throw new Error('The sample server cannot be read');
      return this.catalog();
    });
  }

  save(changes: Record<string, SettingValue>): Promise<WorldCatalog> {
    return this.settle(() => {
      this.saved = { ...this.saved, ...changes };
      this.conflicts = [];
      return this.catalog();
    });
  }

  // Development tools: not part of the repository contract.

  setConflict(on: boolean) {
    this.conflicts = on ? [SAMPLE_CONFLICT] : [];
  }

  setFailing(failing: boolean) {
    this.failing = failing;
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
    this.saved = {};
    this.conflicts = [];
    this.failing = false;
  }

  private catalog(): WorldCatalog {
    const categories = sampleCategories().map((category) => ({
      ...category,
      groups: category.groups.map((group) => ({
        ...group,
        settings: group.settings.map((setting) => ({
          ...setting,
          value: this.saved[setting.key] ?? setting.value,
        })),
      })),
    }));

    return {
      categories,
      conflicts: [...this.conflicts],
      administrators: SAMPLE_ADMINISTRATORS,
    };
  }

  private async settle<T>(read: () => T): Promise<T> {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    await this.gate;
    return read();
  }
}

export function createMockWorldRepository(): MockWorldRepository {
  return new MockWorldRepository();
}
