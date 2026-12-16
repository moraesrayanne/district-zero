import {
  type ContainerState,
  type ContainerStats,
  type LogLine,
  type LogsQuery,
  type PowerResult,
} from '@dz/shared/controller';
import { type ControllerPort } from '../../../modules/server/ports';
import { type Clock } from '../../clock';
import { type SimulatorScenario } from '../../config';
import { game } from './scripts/builder';
import { SCRIPTS, type Script } from './scripts';
import { simulatedStats } from './stats-curve';

// Saving the world takes a few seconds in the real game; this is what the stop waits for.
export const STOP_DURATION_MS = 3_000;
export const FOLLOW_POLL_MS = 250;

const KILLED_EXIT_CODE = 137;

export interface SimulatorOptions {
  clock: Clock;
  scenario?: SimulatorScenario;
  // How many times faster than the real game the script runs: a startup of minutes lasts seconds.
  speed?: number;
  // Waits without touching the clock, so tests pass a fake that advances it instead.
  sleep?: (milliseconds: number) => Promise<void>;
  // Called once the game has saved and stopped, with the container already stopped: a test uses
  // it to rewrite the files as the real game does when it shuts down.
  onStopped?: () => void;
}

interface Run {
  scenario: SimulatorScenario;
  startedAtMs: number;
  script: Script;
  endedAtMs: number | null;
  // Lines the simulator itself writes (the shutdown), as opposed to the scenario's script.
  extra: { atMs: number; text: string }[];
}

interface TimedLine {
  atMs: number;
  text: string;
  stream: 'stdout' | 'stderr';
}

const realSleep = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

const iso = (milliseconds: number) => new Date(milliseconds).toISOString();

// In memory only: it never touches the disk or the network. The state is computed from the
// clock whenever it is asked for, so a fake clock makes every scenario deterministic.
export class ControllerSimulator implements ControllerPort {
  private readonly clock: Clock;
  private readonly speed: number;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly onStopped: (() => void) | undefined;
  private scenario: SimulatorScenario;
  private runs: Run[] = [];
  private restartCount = 0;
  private exitCode = 0;
  private finishedAtMs: number | null = null;
  private stopping: Promise<void> | null = null;

  constructor(options: SimulatorOptions) {
    this.clock = options.clock;
    this.scenario = options.scenario ?? 'normal';
    this.speed = options.speed ?? 1;
    this.sleep = options.sleep ?? realSleep;
    this.onStopped = options.onStopped;
  }

  // The scenario applies to the next start; a container that is running keeps its script.
  setScenario(scenario: SimulatorScenario): void {
    this.scenario = scenario;
  }

  // A container that never ran, with an empty log.
  reset(): void {
    this.runs = [];
    this.restartCount = 0;
    this.exitCode = 0;
    this.finishedAtMs = null;
  }

  // Someone started the container outside the dashboard (for instance on the VPS): no operation
  // asked for it.
  externalStart(): void {
    this.settle();
    if (this.runningRun()) return;
    this.begin(this.nowMs());
  }

  // Someone restarted the container outside the dashboard (`docker restart`): it stops and starts
  // again at once, so a reading in between never sees it stopped. Restarts made by hand do not
  // count as restarts of the policy, and the new run begins at the instant of the call.
  externalRestart(): void {
    this.settle();
    const run = this.runningRun();
    if (run) this.end(run, this.nowMs(), 0);
    this.begin(this.nowMs());
  }

  // The game dies without the restart policy bringing it back.
  kill(): void {
    this.settle();
    const run = this.runningRun();
    if (!run) return;
    this.end(run, this.nowMs(), KILLED_EXIT_CODE);
  }

  getState(): Promise<ContainerState> {
    this.settle();
    const last = this.runs.at(-1);
    const running = this.runningRun() !== undefined;
    const status = running ? 'running' : last ? 'exited' : 'created';

    return Promise.resolve({
      status,
      running,
      startedAt: last ? iso(last.startedAtMs) : null,
      finishedAt: this.finishedAtMs === null ? null : iso(this.finishedAtMs),
      // Docker reports 0 until the container has exited.
      exitCode: running ? 0 : this.exitCode,
      oomKilled: false,
      restartCount: this.restartCount,
      observedAt: iso(this.nowMs()),
    });
  }

  getStats(): Promise<ContainerStats | null> {
    this.settle();
    const run = this.runningRun();
    if (!run) return Promise.resolve(null);

    const nowMs = this.nowMs();
    return Promise.resolve(simulatedStats((nowMs - run.startedAtMs) / 1000, nowMs));
  }

  start(): Promise<PowerResult> {
    this.settle();
    if (this.runningRun()) return Promise.resolve({ changed: false });
    this.begin(this.nowMs());
    return Promise.resolve({ changed: true });
  }

  async stop(): Promise<PowerResult> {
    if (this.stopping) {
      await this.stopping;
      return { changed: false };
    }

    this.settle();
    const run = this.runningRun();
    if (!run) return { changed: false };

    this.stopping = this.shutDown(run);
    try {
      await this.stopping;
    } finally {
      this.stopping = null;
    }
    return { changed: true };
  }

  async restart(): Promise<PowerResult> {
    await this.stop();
    await this.start();
    return { changed: true };
  }

  logs(query: LogsQuery): AsyncIterable<LogLine> {
    return this.readLogs(query);
  }

  private nowMs(): number {
    return this.clock.now().getTime();
  }

  private scaled(milliseconds: number): number {
    return Math.round(milliseconds / this.speed);
  }

  private runningRun(): Run | undefined {
    const last = this.runs.at(-1);
    return last?.endedAtMs === null ? last : undefined;
  }

  private begin(atMs: number, scenario: SimulatorScenario = this.scenario): void {
    this.runs.push({
      scenario,
      startedAtMs: atMs,
      script: SCRIPTS[scenario],
      endedAtMs: null,
      extra: [],
    });
  }

  private end(run: Run, atMs: number, exitCode: number): void {
    run.endedAtMs = atMs;
    this.exitCode = exitCode;
    this.finishedAtMs = atMs;
  }

  // Applies what happened by itself since the last call: a script that ends the container and,
  // when the restart policy says so, the restart that follows (which runs the normal script).
  private settle(): void {
    for (;;) {
      const run = this.runningRun();
      const exit = run?.script.exit;
      if (!run || !exit) return;

      const exitAtMs = run.startedAtMs + this.scaled(exit.atMs);
      if (this.nowMs() < exitAtMs) return;

      this.end(run, exitAtMs, exit.code);
      if (!exit.restart) return;
      this.restartCount += 1;
      this.begin(exitAtMs, exit.again === true ? run.scenario : 'normal');
    }
  }

  private async shutDown(run: Run): Promise<void> {
    run.extra.push({ atMs: this.nowMs(), text: game('Shutdown handling started.') });
    await this.sleep(STOP_DURATION_MS);

    this.settle();
    // The game may have died by itself while the save was running.
    if (run.endedAtMs !== null) return;
    this.end(run, this.nowMs(), 0);
    run.extra.push({ atMs: this.nowMs(), text: game('Shutdown handling finished.') });
    this.onStopped?.();
  }

  private visibleLines(): TimedLine[] {
    const now = this.nowMs();

    return this.runs.flatMap((run) => {
      const until = Math.min(now, run.endedAtMs ?? now);
      const scripted = run.script.lines.map((line): TimedLine => ({
        atMs: run.startedAtMs + this.scaled(line.atMs),
        text: line.text,
        stream: line.stream ?? 'stdout',
      }));
      const own = run.extra.map((line): TimedLine => ({ ...line, stream: 'stdout' }));

      return [...scripted, ...own]
        .filter((line) => line.atMs <= until)
        .sort((a, b) => a.atMs - b.atMs);
    });
  }

  private async *readLogs(query: LogsQuery): AsyncGenerator<LogLine> {
    this.settle();
    const sinceMs = query.since === undefined ? -Infinity : Date.parse(query.since);
    const existing = this.visibleLines();
    const recent = existing.filter((line) => line.atMs >= sinceMs).slice(-query.tail);
    yield* recent.map(toLogLine);
    if (!query.follow) return;

    let delivered = existing.length;
    while (this.runningRun()) {
      await this.sleep(FOLLOW_POLL_MS);
      this.settle();

      const current = this.visibleLines();
      // A reset empties the log: there is nothing left to follow.
      if (current.length < delivered) return;
      yield* current.slice(delivered).map(toLogLine);
      delivered = current.length;
    }
  }
}

function toLogLine(line: TimedLine): LogLine {
  return { stream: line.stream, at: iso(line.atMs), text: line.text };
}
