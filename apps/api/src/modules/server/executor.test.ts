import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Author } from '@dz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createWriteGuard } from '../../core/write-guard';
import { createBackupLock, type BackupLock } from '../backup';
import { createFakeClock } from '../../platform/clock';
import { type SimulatorScenario } from '../../platform/config';
import { ControllerSimulator } from '../../platform/controller-client/simulator/simulator';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger/capture';
import {
  CHANGED_OUTSIDE,
  createExecutor,
  POWER_PLANS,
  STOP_WAIT_CEILING_MS,
  type Executor,
  type OperationHandle,
  type OperationOutcome,
  type PlanStep,
  type Requester,
} from './executor';
import { createOperationsRepository } from './operations-repository';
import { noHooks, type OperationHooks } from './ports';
import { createObservationsRepository } from './repository';
import { operations } from './schema';
import { createSupervisor, type Supervisor, type SupervisorEvent } from './supervisor';

const START = new Date('2026-12-08T12:00:00.000Z');
const ADMIN: Author = { kind: 'user', id: 1, name: 'Admin' };
const REQUESTER: Requester = { author: ADMIN, ip: '203.0.113.9' };

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

async function flush() {
  for (let round = 0; round < 12; round += 1) await yieldToEventLoop();
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

interface RigOptions {
  scenario?: SimulatorScenario;
  hooks?: OperationHooks;
  hangStop?: boolean;
  database?: TestDatabase;
  simulator?: ControllerSimulator;
  clock?: ReturnType<typeof createFakeClock>;
  runDir?: string;
  backupRequested?: boolean;
}

function createRig(options: RigOptions = {}) {
  const clock = options.clock ?? createFakeClock(START);
  const simulator =
    options.simulator ??
    new ControllerSimulator({
      clock,
      scenario: options.scenario ?? 'normal',
      sleep: yieldToEventLoop,
    });
  const database = options.database ?? createTestDatabase();
  const runDir = options.runDir ?? mkdtempSync(path.join(tmpdir(), 'dz-executor-'));
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const recorded: { actor: unknown; action: string; details?: unknown; ip?: string }[] = [];
  const activity = {
    record: (input: { actor: unknown; action: string; details?: unknown; ip?: string }) => {
      recorded.push(input);
      return Promise.resolve();
    },
  };
  const writeGuard = createWriteGuard({ ok: true });
  const calls: string[] = [];

  const controller = {
    getState: () => simulator.getState(),
    logs: simulator.logs.bind(simulator),
    start: () => {
      calls.push('start');
      return simulator.start();
    },
    stop: () => {
      calls.push('stop');
      if (options.hangStop === true) return new Promise<never>(() => undefined);
      return simulator.stop();
    },
  };

  const supervisor: Supervisor = createSupervisor({
    controller,
    clock,
    events: new EventBus(),
    activity: activity,
    observations: createObservationsRepository(database.db),
    operations: { currentOperation: () => executor.currentOperation() },
    backup: { status: () => backupLock.status() },
    writeGuard,
    logger: captured.logger,
    simulated: true,
    repeat: () => () => undefined,
  });
  const backupLock: BackupLock = createBackupLock({
    runDir,
    writeGuard,
    clock,
    logger: captured.logger,
    activity: activity,
    repeat: () => () => undefined,
  });
  const seen: SupervisorEvent[] = [];
  const executor: Executor = createExecutor({
    controller,
    supervisor: {
      state: () => supervisor.state(),
      dispatch: (event) => {
        seen.push(event);
        supervisor.dispatch(event);
      },
    },
    backupLock,
    operations: createOperationsRepository(database.db),
    hooks: options.hooks ?? noHooks,
    backupRequests: { hasPending: () => Promise.resolve(options.backupRequested === true) },
    activity: activity,
    clock,
    logger: captured.logger,
    sleep: yieldToEventLoop,
  });

  cleanups.push(() => {
    executor.stop();
    supervisor.stop();
    simulator.reset();
  });
  if (options.database === undefined) cleanups.push(() => database.cleanup());
  if (options.runDir === undefined) {
    cleanups.push(() => rmSync(runDir, { recursive: true, force: true }));
  }

  async function advance(milliseconds: number) {
    clock.advance(milliseconds);
    await supervisor.tick();
    await flush();
  }

  async function advanceUntil(condition: () => boolean, stepMs = 2_000, limit = 150) {
    for (let index = 0; index < limit && !condition(); index += 1) await advance(stepMs);
    expect(condition()).toBe(true);
  }

  async function outcomeOf(handle: OperationHandle): Promise<OperationOutcome> {
    const result: { value?: OperationOutcome } = {};
    void handle.finished.then((value) => {
      result.value = value;
    });
    await advanceUntil(() => result.value !== undefined);
    if (result.value === undefined) throw new Error('the operation did not finish');
    return result.value;
  }

  async function bootToOn() {
    await supervisor.start();
    await simulator.start();
    await advanceUntil(() => supervisor.state().status === 'on');
    await advance(2_000);
  }

  const rows = () => database.db.select().from(operations);

  return {
    clock,
    simulator,
    database,
    runDir,
    supervisor,
    backupLock,
    executor,
    recorded,
    captured,
    calls,
    seen,
    rows,
    advance,
    advanceUntil,
    outcomeOf,
    bootToOn,
  };
}

type Rig = ReturnType<typeof createRig>;

function currentStep(rig: Rig) {
  return rig.executor.currentOperation()?.step;
}

describe('start', () => {
  it('saves each step in order, ends succeeded, releases the backup lock and records it', async () => {
    const rig = createRig();
    await rig.supervisor.start();

    const handle = await rig.executor.run('start', REQUESTER);
    const outcome = await rig.outcomeOf(handle);

    expect(handle.operation).toMatchObject({ id: 1, kind: 'start', step: 'before_start' });
    expect(outcome).toEqual({
      operationId: 1,
      kind: 'start',
      status: 'succeeded',
      errorCode: null,
    });
    expect(
      rig.seen.map((event) => (event.type === 'operation.step' ? event.step : event.type)),
    ).toEqual(['operation.started', 'controller_start', 'waiting_started', 'operation.finished']);
    const [row] = await rig.rows();
    expect(row).toMatchObject({
      kind: 'start',
      requestedBy: 1,
      status: 'succeeded',
      step: 'waiting_started',
      errorCode: null,
    });
    expect(row?.finishedAt).not.toBeNull();
    expect(await rig.backupLock.status()).toEqual({ held: false });
    expect(rig.supervisor.state()).toMatchObject({ status: 'on', operation: null });
    expect(rig.recorded).toEqual([
      {
        actor: 1,
        action: 'server.start',
        details: { operationId: 1, result: 'succeeded' },
        ip: '203.0.113.9',
      },
    ]);
  });

  it('ends failed with START_FAILED when the start fails', async () => {
    const rig = createRig({ scenario: 'start_fail' });
    await rig.supervisor.start();

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
    expect((await rig.rows())[0]).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
    expect(await rig.backupLock.status()).toEqual({ held: false });
  });

  it('does not start a server that is already on', async () => {
    const rig = createRig();
    await rig.bootToOn();

    await expect(rig.executor.run('start', REQUESTER)).rejects.toMatchObject({
      code: 'INVALID_SERVER_STATE',
      details: { status: 'on' },
    });
    expect(await rig.rows()).toEqual([]);
  });

  it('says there is no contact when the controller does not answer', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    rig.simulator.getState = () => Promise.reject(new Error('down'));

    await expect(rig.executor.run('start', REQUESTER)).rejects.toMatchObject({
      code: 'CONTROLLER_UNAVAILABLE',
    });
    expect(await rig.rows()).toEqual([]);
  });
});

describe('one operation at a time', () => {
  it('answers SERVER_BUSY, with the running operation, to a second request', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    const first = await rig.executor.run('start', REQUESTER);

    const second = rig.executor.run('start', { author: { kind: 'user', id: 2, name: 'Other' } });

    await expect(second).rejects.toMatchObject({
      code: 'SERVER_BUSY',
      details: { operation: { id: first.operation.id, kind: 'start' } },
    });
    await rig.outcomeOf(first);
  });

  it('lets only one of two simultaneous requests through', async () => {
    const rig = createRig();
    await rig.supervisor.start();

    const results = await Promise.allSettled([
      rig.executor.run('start', REQUESTER),
      rig.executor.run('start', REQUESTER),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result) => result.status === 'rejected');
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ code: 'SERVER_BUSY' });
    expect(await rig.rows()).toHaveLength(1);
  });

  it('answers BACKUP_RUNNING while the backup holds the lock, and creates nothing', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    mkdirSync(path.join(rig.runDir, 'backup.lock'));
    writeFileSync(
      path.join(rig.runDir, 'backup.lock', 'owner'),
      `owner=backup\nacquired_at=${Math.floor(START.getTime() / 1000)}\n`,
    );

    await expect(rig.executor.run('start', REQUESTER)).rejects.toMatchObject({
      code: 'BACKUP_RUNNING',
    });

    expect(await rig.rows()).toEqual([]);
    expect(rig.calls).toEqual([]);
    expect(rig.executor.currentOperation()).toBeNull();
  });

  it('answers BACKUP_RUNNING to a start while a requested backup waits for the server', async () => {
    const rig = createRig({ backupRequested: true });
    await rig.supervisor.start();

    await expect(rig.executor.run('start', REQUESTER)).rejects.toMatchObject({
      code: 'BACKUP_RUNNING',
    });

    expect(await rig.rows()).toEqual([]);
    expect(rig.calls).toEqual([]);
  });

  it('frees the slot when the request is refused', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await expect(rig.executor.run('start', REQUESTER)).rejects.toMatchObject({
      code: 'INVALID_SERVER_STATE',
    });

    const handle = await rig.executor.run('stop', REQUESTER);

    expect(handle.operation.kind).toBe('stop');
    await rig.outcomeOf(handle);
  });
});

describe('stop and restart', () => {
  it('stops: waits for the container, then runs the hook', async () => {
    const order: string[] = [];
    const rig = createRig({
      hooks: {
        beforeStart: () => Promise.resolve(),
        afterStop: async () => {
          order.push(`afterStop running=${String((await rig.simulator.getState()).running)}`);
        },
      },
    });
    await rig.bootToOn();

    const outcome = await rig.outcomeOf(await rig.executor.run('stop', REQUESTER));

    expect(outcome.status).toBe('succeeded');
    expect(order).toEqual(['afterStop running=false']);
    expect(rig.supervisor.state()).toMatchObject({ status: 'off', incident: null });
    expect(rig.recorded.at(-1)).toMatchObject({ action: 'server.stop', actor: 1 });
  });

  it('restarts calling afterStop and then beforeStart, with the container stopped in both', async () => {
    const order: string[] = [];
    const watch = (name: string) => async () => {
      order.push(`${name} running=${String((await rig.simulator.getState()).running)}`);
    };
    const rig = createRig({
      hooks: { beforeStart: watch('beforeStart'), afterStop: watch('afterStop') },
    });
    await rig.bootToOn();

    const outcome = await rig.outcomeOf(await rig.executor.run('restart', REQUESTER));

    expect(outcome.status).toBe('succeeded');
    expect(order).toEqual(['afterStop running=false', 'beforeStart running=false']);
    expect(rig.calls).toEqual(['stop', 'start']);
    expect(rig.supervisor.state()).toMatchObject({ status: 'on', incident: null });
    expect(
      rig.seen.filter((event) => event.type === 'operation.step').map((event) => event.step),
    ).toEqual(POWER_PLANS.restart.slice(1));
  });

  it('does not start the server when beforeStart fails', async () => {
    const rig = createRig({
      hooks: {
        beforeStart: () => Promise.reject(new AppError('WRITES_BLOCKED')),
        afterStop: () => Promise.resolve(),
      },
    });
    await rig.supervisor.start();

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'WRITES_BLOCKED' });
    expect(rig.calls).toEqual([]);
    expect((await rig.simulator.getState()).running).toBe(false);
    expect(rig.supervisor.state()).toMatchObject({ status: 'failed', operation: null });
    expect(await rig.backupLock.status()).toEqual({ held: false });
  });

  it('gives a hook that fails in its own way the code HOOK_FAILED', async () => {
    const rig = createRig({
      hooks: {
        beforeStart: () => Promise.reject(new Error('disk')),
        afterStop: () => Promise.resolve(),
      },
    });
    await rig.supervisor.start();

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'HOOK_FAILED' });
  });
});

describe('the API restarting in the middle of an operation', () => {
  function reopen(rig: Rig, options: Partial<RigOptions> = {}) {
    return createRig({
      database: rig.database,
      simulator: rig.simulator,
      clock: rig.clock,
      runDir: rig.runDir,
      ...options,
    });
  }

  it('resumes a restart that was waiting for the start and ends it succeeded', async () => {
    const first = createRig();
    await first.bootToOn();
    await first.executor.run('restart', REQUESTER);
    await first.advanceUntil(() => currentStep(first) === 'waiting_started');
    first.executor.stop();
    first.supervisor.stop();
    await flush();
    const token = (await first.rows())[0]?.lockToken;
    expect(token).toBeTruthy();

    const second = reopen(first);
    await second.executor.reconcile();
    await second.supervisor.start();

    expect(second.executor.currentOperation()).toMatchObject({ id: 1, kind: 'restart' });
    expect(second.supervisor.state().operation).toMatchObject({ id: 1, kind: 'restart' });
    await second.advanceUntil(() => second.executor.currentOperation() === null);

    expect((await second.rows())[0]).toMatchObject({
      status: 'succeeded',
      errorCode: null,
      lockToken: token,
    });
    expect(second.supervisor.state()).toMatchObject({ status: 'on', operation: null });
    expect(await second.backupLock.status()).toEqual({ held: false });
    expect(second.calls).toEqual([]);
    expect(second.recorded.at(-1)).toEqual({
      actor: 1,
      action: 'server.restart',
      details: { operationId: 1, result: 'succeeded' },
    });
  });

  it('closes as INTERRUPTED what was still stopping, without calling the controller again', async () => {
    const first = createRig({ hangStop: true });
    await first.bootToOn();
    await first.executor.run('restart', REQUESTER);
    await flush();
    expect(first.calls).toEqual(['stop']);
    expect(currentStep(first)).toBe('controller_stop');
    first.executor.stop();
    first.supervisor.stop();

    const second = reopen(first);
    await second.executor.reconcile();
    await second.supervisor.start();

    expect((await second.rows())[0]).toMatchObject({ status: 'failed', errorCode: 'INTERRUPTED' });
    expect(second.calls).toEqual([]);
    expect(second.executor.currentOperation()).toBeNull();
    expect(second.supervisor.state().operation).toBeNull();
    expect(await second.backupLock.status()).toEqual({ held: false });
    expect(second.recorded).toEqual([
      {
        actor: 'system',
        action: 'server.restart',
        details: { operationId: 1, result: 'failed', errorCode: 'INTERRUPTED' },
      },
    ]);
  });

  it('releases a dashboard lock that no running operation owns', async () => {
    const rig = createRig();
    await rig.backupLock.acquire('start');
    expect(await rig.backupLock.status()).toMatchObject({ held: true, owner: 'dashboard' });

    await rig.executor.reconcile();

    expect(await rig.backupLock.status()).toEqual({ held: false });
  });

  it('never touches the lock of the backup script', async () => {
    const rig = createRig();
    mkdirSync(path.join(rig.runDir, 'backup.lock'));
    writeFileSync(
      path.join(rig.runDir, 'backup.lock', 'owner'),
      `owner=backup\nacquired_at=${Math.floor(START.getTime() / 1000)}\n`,
    );

    await rig.executor.reconcile();

    expect(readdirSync(rig.runDir)).toContain('backup.lock');
    expect(readFileSync(path.join(rig.runDir, 'backup.lock', 'owner'), 'utf8')).toContain(
      'owner=backup',
    );
  });
});

describe('runExclusive', () => {
  it('holds the slot and the backup lock while the steps of another module run', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    const gate: { open: () => void } = { open: () => undefined };
    const opened = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
    const seenInStep: unknown[] = [];
    const steps: PlanStep[] = [
      {
        name: 'write_files',
        run: async (context) => {
          seenInStep.push(await rig.backupLock.status(), context.operationId);
          await opened;
        },
      },
      { name: 'verify', run: () => Promise.resolve() },
    ];

    const handle = await rig.executor.runExclusive('write', REQUESTER, steps);

    expect(handle.operation).toMatchObject({ kind: 'write', step: 'write_files' });
    await expect(rig.executor.run('start', REQUESTER)).rejects.toMatchObject({
      code: 'SERVER_BUSY',
      details: { operation: { kind: 'write' } },
    });
    await expect(rig.executor.runExclusive('write', REQUESTER, steps)).rejects.toMatchObject({
      code: 'SERVER_BUSY',
    });
    gate.open();
    const outcome = await handle.finished;

    expect(outcome).toMatchObject({ kind: 'write', status: 'succeeded' });
    expect(seenInStep[0]).toMatchObject({ held: true, owner: 'dashboard' });
    expect(await rig.backupLock.status()).toEqual({ held: false });
    expect((await rig.rows())[0]).toMatchObject({
      kind: 'write',
      status: 'succeeded',
      step: 'verify',
    });
    expect(rig.recorded).toEqual([]);
  });

  it('answers BACKUP_RUNNING while the backup holds the lock', async () => {
    const rig = createRig();
    mkdirSync(path.join(rig.runDir, 'backup.lock'));
    writeFileSync(
      path.join(rig.runDir, 'backup.lock', 'owner'),
      `owner=backup\nacquired_at=${Math.floor(START.getTime() / 1000)}\n`,
    );

    await expect(
      rig.executor.runExclusive('recover', REQUESTER, [
        { name: 'a', run: () => Promise.resolve() },
      ]),
    ).rejects.toMatchObject({ code: 'BACKUP_RUNNING' });
    expect(await rig.rows()).toEqual([]);
  });

  it('ends failed with the code of the step that threw an AppError', async () => {
    const rig = createRig();
    await rig.supervisor.start();

    const handle = await rig.executor.runExclusive('write', REQUESTER, [
      { name: 'a', run: () => Promise.reject(new AppError('VALIDATION_ERROR')) },
    ]);

    expect(await handle.finished).toMatchObject({
      status: 'failed',
      errorCode: 'VALIDATION_ERROR',
    });
    expect(rig.executor.currentOperation()).toBeNull();
  });
});

// What happened on the VPS in rc.5: someone ran `docker restart` while the dashboard restarted the
// server. Every wait of the plan has to end by itself, long before its ceiling, with the status
// following the container.
describe('a container changed outside the dashboard during an operation', () => {
  const FAST_MS = 60_000;
  const elapsed = (rig: Rig, from: number) => rig.clock.now().getTime() - from;

  // The controller answers the stop and the container goes on running: the outside restart and
  // the stop of the dashboard crossed each other.
  function stopDoesNothing(rig: Rig) {
    rig.simulator.stop = () => Promise.resolve({ changed: true });
  }

  it('ends a restart stopped and started again between two readings, and does not stay on "Desligando"', async () => {
    const rig = createRig();
    await rig.bootToOn();
    stopDoesNothing(rig);
    const from = rig.clock.now().getTime();

    const handle = await rig.executor.run('restart', REQUESTER);
    expect(rig.supervisor.state().status).toBe('stopping');
    rig.clock.advance(1_000);
    rig.simulator.externalRestart();
    const outcome = await rig.outcomeOf(handle);

    expect(outcome).toMatchObject({ status: 'failed', errorCode: CHANGED_OUTSIDE });
    expect(elapsed(rig, from)).toBeLessThan(FAST_MS);
    expect(rig.supervisor.state()).toMatchObject({ status: 'starting', operation: null });
    expect(await rig.backupLock.status()).toEqual({ held: false });
    expect(rig.recorded.at(-1)).toMatchObject({
      action: 'server.restart',
      details: { result: 'failed', errorCode: CHANGED_OUTSIDE },
    });

    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');
    expect(rig.supervisor.state()).toMatchObject({ status: 'on', incident: null });
    // The players list reads the log only when the game said SERVER STARTED in this run: with the
    // status on and the marker read, the warning of the log is gone.
    expect(rig.supervisor.gameRun()).toMatchObject({ kind: 'running', ready: true });
  });

  it('ends a stop in the same way', async () => {
    const rig = createRig();
    await rig.bootToOn();
    stopDoesNothing(rig);
    const handle = await rig.executor.run('stop', REQUESTER);
    rig.clock.advance(1_000);
    rig.simulator.externalRestart();

    const outcome = await rig.outcomeOf(handle);

    expect(outcome).toMatchObject({ status: 'failed', errorCode: CHANGED_OUTSIDE });
    expect(rig.supervisor.state().status).not.toBe('stopping');
  });

  it('ends a restart when someone starts the container while the changes are applied', async () => {
    const beforeStart = { calls: 0 };
    const rig = createRig({
      hooks: {
        afterStop: () => {
          rig.simulator.externalStart();
          return Promise.resolve();
        },
        beforeStart: () => {
          beforeStart.calls += 1;
          return Promise.resolve();
        },
      },
    });
    await rig.bootToOn();

    const outcome = await rig.outcomeOf(await rig.executor.run('restart', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: CHANGED_OUTSIDE });
    // The files are not rewritten under a game that someone else started, and the dashboard does
    // not tell the controller to start what already runs.
    expect(beforeStart.calls).toBe(0);
    expect(rig.calls).toEqual(['stop']);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');
    expect(rig.supervisor.state().operation).toBeNull();
  });

  it('ends a start whose game is restarted outside while it loads', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    const from = rig.clock.now().getTime();
    const handle = await rig.executor.run('start', REQUESTER);
    await rig.advanceUntil(() => currentStep(rig) === 'waiting_started');
    await rig.advance(2_000);
    rig.clock.advance(1_000);
    rig.simulator.externalRestart();

    const outcome = await rig.outcomeOf(handle);

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
    expect(elapsed(rig, from)).toBeLessThan(FAST_MS);
    expect(rig.supervisor.state().status).toBe('failed');
    // The game that is running reaches SERVER STARTED: the status follows it.
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');
  });

  it('ends a start whose game is restarted outside while it updates', async () => {
    const rig = createRig({ scenario: 'update' });
    await rig.supervisor.start();
    const handle = await rig.executor.run('start', REQUESTER);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'updating');
    await rig.advance(2_000);
    rig.clock.advance(1_000);
    rig.simulator.externalRestart();

    const outcome = await rig.outcomeOf(handle);

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
    expect(rig.supervisor.state().status).not.toBe('updating');
  });

  it('ends a restart whose game is restarted outside after the dashboard started it', async () => {
    const rig = createRig();
    await rig.bootToOn();
    const handle = await rig.executor.run('restart', REQUESTER);
    await rig.advanceUntil(() => currentStep(rig) === 'waiting_started');
    await rig.advance(2_000);
    rig.clock.advance(1_000);
    rig.simulator.externalRestart();

    const outcome = await rig.outcomeOf(handle);

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
    expect(rig.supervisor.state().operation).toBeNull();
  });

  it('gives "Falhou ao ligar" when the controller starts nothing and the container never comes up', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    rig.simulator.start = () => Promise.resolve({ changed: true });
    const from = rig.clock.now().getTime();

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
    expect(elapsed(rig, from)).toBeLessThan(FAST_MS);
    expect(rig.supervisor.state()).toMatchObject({ status: 'failed', operation: null });
  });

  it('ends the stop of an undo when the container is restarted outside while it stops', async () => {
    const rig = createRig({ scenario: 'hang' });
    await rig.supervisor.start();
    const hung = await rig.executor.run('start', REQUESTER);
    // The time limit of a start is 10 minutes: the readings jump over it.
    await rig.advanceUntil(() => rig.supervisor.state().status === 'failed', 30_000, 40);
    await rig.outcomeOf(hung);
    expect(rig.supervisor.state().status).toBe('failed');
    stopDoesNothing(rig);
    const restored = { calls: 0 };

    const handle = await rig.executor.recover(REQUESTER, {
      name: 'restore',
      run: () => {
        restored.calls += 1;
        return Promise.resolve();
      },
    });
    await flush();
    rig.clock.advance(1_000);
    rig.simulator.externalRestart();
    const outcome = await rig.outcomeOf(handle);

    expect(outcome).toMatchObject({ status: 'failed', errorCode: CHANGED_OUTSIDE });
    expect(restored.calls).toBe(0);
  });

  it('keeps the limit of the stop for a container that does not stop at all', async () => {
    const rig = createRig();
    await rig.bootToOn();
    stopDoesNothing(rig);
    const from = rig.clock.now().getTime();

    const outcome = await rig.outcomeOf(await rig.executor.run('stop', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'STOP_WAIT_EXCEEDED' });
    expect(elapsed(rig, from)).toBeGreaterThanOrEqual(STOP_WAIT_CEILING_MS);
    expect(rig.supervisor.state().status).toBe('problem');
  });
});

describe('who may start and stop the container', () => {
  function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return entry.name.endsWith('.ts') ? [full] : [];
    });
  }

  it('is only the executor', () => {
    const root = path.resolve(__dirname, '../..');
    const allowed = [
      path.join('modules', 'server', 'executor.ts'),
      path.join('platform', 'controller-client'),
    ];
    const offenders = sourceFiles(root)
      .map((file) => path.relative(root, file))
      .filter((file) => !file.endsWith('.test.ts'))
      .filter((file) => !allowed.some((entry) => file.startsWith(entry)))
      .filter((file) =>
        /\bcontroller(?:\.port)?\??\.(start|stop|restart)\(/.test(
          readFileSync(path.join(root, file), 'utf8'),
        ),
      );

    expect(offenders).toEqual([]);
  });
});
