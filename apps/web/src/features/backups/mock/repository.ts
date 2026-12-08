import type { BackupsRepository } from '../repository';
import type { BackupsOverview } from '../types';

import { sampleOverview, type BackupsScenario } from './data';

const LATENCY_MS = 120;

// The sample server of the Backups screen: one fixed week, in the state the scenario picks.
export class MockBackupsRepository implements BackupsRepository {
  private scenario: BackupsScenario = 'failed';
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  getOverview(): Promise<BackupsOverview> {
    return this.settle(() => sampleOverview(this.scenario));
  }

  // Development tools: not part of the repository contract.

  setScenario(scenario: BackupsScenario) {
    this.scenario = scenario;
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
    this.scenario = 'failed';
  }

  private async settle<T>(read: () => T): Promise<T> {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    await this.gate;
    return read();
  }
}

export function createMockBackupsRepository(): MockBackupsRepository {
  return new MockBackupsRepository();
}
