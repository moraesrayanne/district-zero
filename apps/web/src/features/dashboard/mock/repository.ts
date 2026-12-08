import type { DashboardEvent } from '../state-machine';
import { canRun, canStart, reduce } from '../state-machine';
import type { DashboardRepository } from '../repository';
import type { AutoShutdownChange, DashboardSnapshot, HistoryQuery, HistorySeries } from '../types';

import { createSampleSnapshot } from './data';
import { sampleHistory } from './history';

// How long each step of the sample start takes on screen, and how much clock each one stands for
// (the finished steps then show "12 s", "1 min 04 s" like the design).
const START_DELAYS_MS = { update: 1600, loadWorld: 2200, ready: 2600 };
const START_CLOCK_MS = { update: 12_000, loadWorld: 64_000, ready: 38_000 };
const STOP_DELAY_MS = 2200;
const STOP_CLOCK_MS = 8000;

const LATENCY_MS = 80;

type Listener = (snapshot: DashboardSnapshot) => void;

// The sample server: it keeps one snapshot, moves it with the state machine of the Specs, and
// runs the start and stop sequences on timers, as the design prototype does.
export class MockDashboardRepository implements DashboardRepository {
  private snapshot: DashboardSnapshot;
  private readonly listeners = new Set<Listener>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  constructor(initial: DashboardSnapshot = createSampleSnapshot()) {
    this.snapshot = initial;
  }

  getSnapshot(): Promise<DashboardSnapshot> {
    return this.settle(() => this.snapshot);
  }

  getHistory({ metric, range }: HistoryQuery): Promise<HistorySeries> {
    const running = ['on', 'problem', 'stopping'].includes(this.snapshot.status);
    return this.settle(() => sampleHistory({ metric, range, serverRunning: running }));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): Promise<void> {
    return this.settle(() => {
      if (!canStart(this.snapshot)) return;
      this.send({ type: 'START' });
      this.runStartSequence();
    });
  }

  restart(): Promise<void> {
    return this.settle(() => {
      if (!canRun(this.snapshot)) return;
      this.send({ type: 'RESTART' });
      this.later(STOP_DELAY_MS, () => {
        this.advance(STOP_CLOCK_MS, { type: 'STOPPED' });
        this.runStartSequence();
      });
    });
  }

  stop(): Promise<void> {
    return this.settle(() => {
      if (!canRun(this.snapshot)) return;
      this.send({ type: 'STOP' });
      this.later(STOP_DELAY_MS, () => {
        this.advance(STOP_CLOCK_MS, { type: 'STOPPED' });
      });
    });
  }

  discardPending(id: string): Promise<void> {
    return this.settle(() => {
      this.publish({
        ...this.snapshot,
        pending: this.snapshot.pending.filter((change) => change.id !== id),
      });
    });
  }

  discardAllPending(): Promise<void> {
    return this.settle(() => {
      this.publish({ ...this.snapshot, pending: [] });
    });
  }

  setAutoShutdown(change: AutoShutdownChange): Promise<void> {
    return this.settle(() => {
      this.publish({
        ...this.snapshot,
        autoShutdown: { ...this.snapshot.autoShutdown, ...change },
      });
    });
  }

  // Development tools: not part of the repository contract.

  // Replaces the state (a scenario of the dev picker) and drops whatever sequence was running.
  load(snapshot: DashboardSnapshot) {
    this.cancelTimers();
    this.releaseLoading();
    this.publish(snapshot);
    if (snapshot.status === 'stopping')
      this.later(STOP_DELAY_MS, () => this.send({ type: 'STOPPED' }));
  }

  // Makes the next reads wait, so the skeleton of the loading state can be seen.
  hold() {
    this.cancelTimers();
    this.gate = new Promise((resolve) => {
      this.releaseGate = resolve;
    });
  }

  dispose() {
    this.cancelTimers();
    this.listeners.clear();
    this.releaseLoading();
  }

  // Applies one event of the state machine, with a clock that moved `clockMs` since the last one.
  private advance(clockMs: number, event: DashboardEvent) {
    const at = new Date(new Date(this.snapshot.now).getTime() + clockMs).toISOString();
    this.publish(reduce(this.snapshot, event, at));
  }

  private send(event: DashboardEvent) {
    this.advance(0, event);
  }

  private runStartSequence() {
    const { update, loadWorld, ready } = START_DELAYS_MS;
    const updateNeeded = this.snapshot.newVersion !== null || this.snapshot.modDownloads > 0;

    this.later(update, () => {
      this.advance(START_CLOCK_MS.update, {
        type: updateNeeded ? 'UPDATE_NEEDED' : 'UPDATE_SKIPPED',
      });
    });
    this.later(update + loadWorld, () => {
      if (updateNeeded) this.advance(START_CLOCK_MS.loadWorld, { type: 'UPDATED' });
    });
    this.later(update + loadWorld + ready, () => {
      this.advance(START_CLOCK_MS.ready, { type: 'READY' });
    });
  }

  private publish(next: DashboardSnapshot) {
    if (next === this.snapshot) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  private later(ms: number, run: () => void) {
    this.timers.push(setTimeout(run, ms));
  }

  private cancelTimers() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  private releaseLoading() {
    this.releaseGate?.();
    this.gate = null;
    this.releaseGate = null;
  }

  // Every call answers a moment later, like a request would.
  private async settle<T>(run: () => T): Promise<T> {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    if (this.gate) await this.gate;
    return run();
  }
}

export function createMockRepository(initial?: DashboardSnapshot): MockDashboardRepository {
  return new MockDashboardRepository(initial);
}
