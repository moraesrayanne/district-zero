import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Author, type ChangeIntent } from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../../platform/clock';
import { ControllerSimulator } from '../../platform/controller-client/simulator/simulator';
import { createTestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createServerFiles } from '../../platform/files';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createBackupLock } from '../backup';
import {
  createExecutor,
  createObservationsRepository,
  createOperationsRepository,
  createSupervisor,
  type Executor,
  type OperationHandle,
  type OperationOutcome,
} from '../server';
import { createChangesHooks } from './hooks';
import { type ServerFiles } from './ports';
import { createChangesRepository } from './repository';
import { createChangesService, type ChangesService } from './service';

const START = new Date('2026-12-09T12:00:00.000Z');
const ANA = { kind: 'user', id: 1, name: 'Ana' } satisfies Author;
const BIA = { kind: 'user', id: 2, name: 'Bia' } satisfies Author;
const INI = [
  'Mods=base',
  'Password=senha-senha-senha',
  'WorkshopItems=100',
  'Map=Muldraugh, KY',
  '',
].join('\n');
const WITH_B = INI.replace('Mods=base', 'Mods=base;modB').replace(
  'WorkshopItems=100',
  'WorkshopItems=100;200',
);

const install = (workshopId: string, modIds: string[], requires: string[] = []): ChangeIntent => ({
  type: 'mod.install',
  workshopId,
  title: `Example ${workshopId}`,
  modIds,
  maps: [],
  requires,
});
const installB = () => install('200', ['modB']);

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));
async function flush() {
  for (let round = 0; round < 12; round += 1) await yieldToEventLoop();
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

interface RigOptions {
  hangStop?: boolean;
}

function createRig(options: RigOptions = {}) {
  const clock = createFakeClock(START);
  const simulator = new ControllerSimulator({
    clock,
    scenario: 'normal',
    sleep: yieldToEventLoop,
  });
  const database = createTestDatabase();
  const root = mkdtempSync(path.join(tmpdir(), 'dz-changes-'));
  const serverDir = path.join(root, 'Server');
  const dataDir = path.join(root, 'data');
  const runDir = path.join(root, 'run');
  for (const dir of [serverDir, dataDir, runDir]) mkdirSync(dir);
  const iniPath = path.join(serverDir, 'district.ini');
  writeFileSync(iniPath, INI);
  const copiesDir = path.join(dataDir, 'file-copies', 'serverIni');

  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const events = new EventBus();
  const published: DzEvent[] = [];
  events.subscribe((event) => {
    if (event.type === 'changes') published.push(event);
  });
  const recorded: { actor: unknown; action: string; details?: Record<string, unknown> }[] = [];
  const activity = {
    record: (input: { actor: unknown; action: string; details?: Record<string, unknown> }) => {
      recorded.push(input);
      return Promise.resolve();
    },
  };
  const writeGuard = createWriteGuard({ ok: true });
  // What happened, in order, to prove what came before what.
  const calls: string[] = [];

  const controller = {
    getState: () => simulator.getState(),
    start: () => {
      calls.push('controller.start');
      return simulator.start();
    },
    stop: () => {
      calls.push('controller.stop');
      if (options.hangStop === true) return new Promise<never>(() => undefined);
      return simulator.stop();
    },
  };

  const realFiles = createServerFiles({
    serverDir,
    dataDir,
    serverName: 'district',
    writeGuard,
    clock,
    logger: captured.logger,
  });
  const beforeReplace: { run?: () => void } = {};
  const files: ServerFiles = {
    readConfigFile: (name) => realFiles.readConfigFile(name),
    snapshot: (name, reason) => {
      calls.push('files.snapshot');
      return realFiles.snapshot(name, reason);
    },
    replaceConfigFile: async (name, change) => {
      calls.push(`files.replace running=${String((await simulator.getState()).running)}`);
      const run = beforeReplace.run;
      beforeReplace.run = undefined;
      run?.();
      return realFiles.replaceConfigFile(name, change);
    },
  };

  const supervisor = createSupervisor({
    controller: { ...controller, logs: simulator.logs.bind(simulator) },
    clock,
    events,
    activity,
    observations: createObservationsRepository(database.db),
    operations: { currentOperation: () => executor.currentOperation() },
    backup: { status: () => backupLock.status() },
    writeGuard,
    logger: captured.logger,
    simulated: true,
    repeat: () => () => undefined,
  });
  const backupLock = createBackupLock({
    runDir,
    writeGuard,
    clock,
    logger: captured.logger,
    activity,
    repeat: () => () => undefined,
  });
  const repository = createChangesRepository(database.db, { clock, logger: captured.logger });
  const changes: ChangesService = createChangesService({
    repository,
    files,
    controller,
    supervisor,
    executor: {
      runExclusive: (kind, requester, steps) => executor.runExclusive(kind, requester, steps),
    },
    activity,
    events,
    logger: captured.logger,
  });
  const executor: Executor = createExecutor({
    controller,
    supervisor,
    backupLock,
    operations: createOperationsRepository(database.db),
    hooks: createChangesHooks(changes),
    activity,
    clock,
    logger: captured.logger,
    sleep: yieldToEventLoop,
  });

  cleanups.push(() => {
    executor.stop();
    supervisor.stop();
    simulator.reset();
    database.cleanup();
    rmSync(root, { recursive: true, force: true });
  });

  async function advance(milliseconds: number) {
    clock.advance(milliseconds);
    await supervisor.tick();
    await flush();
    // The files are real: their promises take real time, which the fake clock does not give.
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  async function advanceUntil(condition: () => boolean, stepMs = 2_000, limit = 400) {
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
    calls.length = 0;
  }

  return {
    changes,
    repository,
    executor,
    supervisor,
    simulator,
    calls,
    recorded,
    published,
    beforeReplace,
    advance,
    outcomeOf,
    bootToOn,
    start: () => supervisor.start(),
    iniText: () => readFileSync(iniPath, 'utf8'),
    writeIni: (text: string) => writeFileSync(iniPath, text),
    copies: () => (readdirSync(copiesDir, { withFileTypes: false }) as string[]).length,
    copiesExist: () => {
      try {
        return readdirSync(copiesDir).length > 0;
      } catch {
        return false;
      }
    },
  };
}

type Rig = ReturnType<typeof createRig>;
const REQUESTER = { author: ANA };

async function failure(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('Expected an AppError');
}

const writes = (rig: Rig) => rig.calls.filter((call) => call.startsWith('files.replace'));

describe('submit with the server off', () => {
  it('writes at once, with a copy before, and says it was applied, in under 2 seconds', async () => {
    const rig = createRig();
    await rig.start();

    const began = performance.now();
    const result = await rig.changes.submit(installB(), ANA, '203.0.113.9');
    const elapsed = performance.now() - began;

    expect(result).toEqual({ result: 'applied', changeId: 1, warnings: [] });
    expect(elapsed).toBeLessThan(2_000);
    expect(rig.iniText()).toBe(WITH_B);
    expect(rig.copies()).toBe(1);
    expect(rig.calls).toEqual(['files.replace running=false']);
    expect(await rig.repository.listPending()).toEqual([]);
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 0 } });
  });

  it('applies without writing and without a copy when nothing changes in the file', async () => {
    const rig = createRig();
    rig.writeIni(WITH_B);
    await rig.start();

    const result = await rig.changes.submit(installB(), ANA);

    expect(result.result).toBe('applied');
    expect(rig.iniText()).toBe(WITH_B);
    expect(rig.calls).toEqual([]);
    expect(rig.copiesExist()).toBe(false);
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('applies together what was waiting, and records who asked and who made each change', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(install('300', ['modC']), BIA.id);

    await rig.changes.submit(installB(), ANA);

    expect(rig.iniText()).toContain('Mods=base;modC;modB');
    expect(rig.recorded.filter((entry) => entry.action === 'changes.applied')).toEqual([
      {
        actor: 1,
        action: 'changes.applied',
        details: {
          operationId: 1,
          changes: 2,
          keys: ['Mods', 'WorkshopItems'],
          mods: [
            { workshopId: '300', type: 'mod.install' },
            { workshopId: '200', type: 'mod.install' },
          ],
          authors: [2, 1],
        },
      },
    ]);
  });

  it('refuses when another operation holds the slot, and saves nothing', async () => {
    const rig = createRig();
    await rig.start();
    await rig.executor.runExclusive('write', REQUESTER, [
      { name: 'hold', run: () => new Promise<void>(() => undefined) },
    ]);

    const error = await failure(rig.changes.submit(installB(), ANA));

    expect(error.code).toBe('SERVER_BUSY');
    expect(await rig.repository.getOpenSet()).toBeNull();
    expect(rig.calls).toEqual([]);
  });

  it('reads the file again and writes over the new content when it changed meanwhile', async () => {
    const rig = createRig();
    await rig.start();
    rig.beforeReplace.run = () => {
      rig.writeIni(INI.replace('Password=senha-senha-senha', 'Password=outra-senha-falsa'));
    };

    const result = await rig.changes.submit(installB(), ANA);

    expect(result.result).toBe('applied');
    expect(rig.iniText()).toBe(
      WITH_B.replace('Password=senha-senha-senha', 'Password=outra-senha-falsa'),
    );
    expect(writes(rig)).toHaveLength(2);
  });

  it('gives up after a second change of the file, and leaves the change pending-free', async () => {
    const rig = createRig();
    await rig.start();
    let round = 0;
    const touch = () => {
      round += 1;
      rig.writeIni(INI.replace('Password=senha-senha-senha', `Password=falsa-${round}`));
    };
    rig.beforeReplace.run = () => {
      touch();
      rig.beforeReplace.run = touch;
    };

    const error = await failure(rig.changes.submit(installB(), ANA));

    expect(error.code).toBe('FILE_CHANGED');
    expect(await rig.repository.getOpenSet()).toBeNull();
    expect(rig.iniText()).not.toContain('modB');
  });

  it('writes nothing when the supervisor says off but the container is running', async () => {
    const rig = createRig();
    await rig.start();
    await rig.simulator.start();

    const error = await failure(rig.changes.submit(installB(), ANA));

    expect(error.code).toBe('SERVER_NOT_STOPPED');
    expect(writes(rig)).toEqual([]);
    expect(rig.iniText()).toBe(INI);
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('does not keep the change when applying fails', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(install('300', ['modC'], ['modD']), BIA.id);
    await rig.repository.addChange(install('400', ['modD'], ['modC']), BIA.id);

    const error = await failure(rig.changes.submit(installB(), ANA));

    expect(error.code).toBe('PENDING_CHANGES_INVALID');
    expect(rig.iniText()).toBe(INI);
    const pending = await rig.repository.listPending();
    expect(pending.map((change) => change.intent.workshopId)).toEqual(['300', '400']);
    expect((await rig.repository.getOpenSet())?.status).toBe('pending');
  });
});

describe('submit with the server in any other state', () => {
  it('keeps the change as pending, with its author, and touches no file', async () => {
    const rig = createRig();
    await rig.bootToOn();

    const result = await rig.changes.submit(installB(), BIA, '203.0.113.9');

    expect(result).toEqual({ result: 'pending', changeId: 1, warnings: [] });
    expect(rig.calls).toEqual([]);
    expect(rig.iniText()).toBe(INI);
    expect(rig.copiesExist()).toBe(false);
    const pending = await rig.repository.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ authorUserId: 2, intent: installB() });
    expect(await rig.changes.hasPending()).toBe(true);
    expect(rig.recorded.at(-1)).toEqual({
      actor: 2,
      action: 'changes.created',
      details: { changeId: 1, type: 'mod.install', workshopId: '200', title: 'Example 200' },
    });
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 1 } });
  });

  it('refuses a change that is not valid', async () => {
    const rig = createRig();
    await rig.bootToOn();
    const bad = { ...installB(), modIds: ['bad;Password=x'] };

    const error = await failure(rig.changes.submit(bad, ANA));

    expect(error.code).toBe('VALIDATION_ERROR');
    expect(await rig.repository.getOpenSet()).toBeNull();
  });
});

describe('the cycle of the server', () => {
  it('applies before the start of the controller', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(installB(), BIA.id);

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome.status).toBe('succeeded');
    expect(rig.calls).toEqual(['files.replace running=false', 'controller.start']);
    expect(rig.iniText()).toBe(WITH_B);
    expect(await rig.repository.listPending()).toEqual([]);
  });

  it('does not start when applying fails, and the changes stay pending', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(install('300', ['modC'], ['modD']), BIA.id);
    await rig.repository.addChange(install('400', ['modD'], ['modC']), BIA.id);

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'PENDING_CHANGES_INVALID' });
    expect(rig.calls).toEqual([]);
    expect(rig.iniText()).toBe(INI);
    expect(await rig.repository.listPending()).toHaveLength(2);
    expect((await rig.repository.getOpenSet())?.status).toBe('pending');
  });

  it('does not start when the file cannot be changed safely', async () => {
    const rig = createRig();
    rig.writeIni('Mods=base\nWorkshopItems=100\n');
    await rig.start();
    await rig.repository.addChange(installB(), BIA.id);

    const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(outcome).toMatchObject({ status: 'failed', errorCode: 'SERVER_INI_INVALID' });
    expect(rig.calls).toEqual([]);
    expect(await rig.repository.listPending()).toHaveLength(1);
  });

  it('applies after the container stopped, and not before', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    const outcome = await rig.outcomeOf(await rig.executor.run('stop', REQUESTER));

    expect(outcome.status).toBe('succeeded');
    expect(rig.calls).toEqual(['controller.stop', 'files.replace running=false']);
    expect(rig.iniText()).toBe(WITH_B);
  });

  it('applies nothing while a stop does not finish', async () => {
    const rig = createRig({ hangStop: true });
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    await rig.executor.run('stop', REQUESTER);
    for (let round = 0; round < 5; round += 1) await rig.advance(2_000);

    expect(rig.calls).toEqual(['controller.stop']);
    expect(rig.iniText()).toBe(INI);
    expect(await rig.repository.listPending()).toHaveLength(1);
  });

  it('applies on a restart with one copy only, and the start that follows finds nothing', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    const outcome = await rig.outcomeOf(await rig.executor.run('restart', REQUESTER));

    expect(outcome.status).toBe('succeeded');
    expect(rig.calls).toEqual([
      'controller.stop',
      'files.replace running=false',
      'controller.start',
    ]);
    expect(rig.iniText()).toBe(WITH_B);
    expect(rig.copies()).toBe(1);
  });

  it('copies the file on a restart even with nothing pending', async () => {
    const rig = createRig();
    await rig.bootToOn();

    const outcome = await rig.outcomeOf(await rig.executor.run('restart', REQUESTER));

    expect(outcome.status).toBe('succeeded');
    expect(rig.calls).toEqual(['controller.stop', 'files.snapshot', 'controller.start']);
    expect(rig.copies()).toBe(1);
    expect(rig.iniText()).toBe(INI);
  });

  it('does not copy on a stop or a start with nothing pending', async () => {
    const rig = createRig();
    await rig.bootToOn();

    await rig.outcomeOf(await rig.executor.run('stop', REQUESTER));
    await rig.outcomeOf(await rig.executor.run('start', REQUESTER));

    expect(rig.calls).toEqual(['controller.stop', 'controller.start']);
    expect(rig.copiesExist()).toBe(false);
  });
});

describe('applyPending', () => {
  it('never writes with the container running', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.simulator.start();

    const error = await failure(
      rig.changes.applyPending({ operationId: 1, kind: 'write', requestedBy: ANA }),
    );

    expect(error.code).toBe('SERVER_NOT_STOPPED');
    expect(writes(rig)).toEqual([]);
    expect(await rig.repository.listPending()).toHaveLength(1);
  });
});

describe('resume', () => {
  const keys = [
    { file: 'serverIni', key: 'Mods', previous: 'base', applied: 'base;modB' },
    { file: 'serverIni', key: 'WorkshopItems', previous: '100', applied: '100;200' },
  ] as const;

  async function leaveApplying(rig: Rig) {
    const { setId } = await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.markApplying(setId, [...keys], 7);
    return setId;
  }

  it('closes the set when the file already has what was going to be written', async () => {
    const rig = createRig();
    rig.writeIni(WITH_B);
    await leaveApplying(rig);

    await rig.changes.resume();

    expect(await rig.repository.getOpenSet()).toBeNull();
    expect(await rig.repository.listPending()).toEqual([]);
    expect(rig.recorded.at(-1)).toMatchObject({
      actor: 'system',
      action: 'changes.applied',
      details: { operationId: 7, resumed: true },
    });
  });

  it('takes the set back to pending when the file is still the old one', async () => {
    const rig = createRig();
    const setId = await leaveApplying(rig);

    await rig.changes.resume();

    expect(await rig.repository.getOpenSet()).toMatchObject({ id: setId, status: 'pending' });
    expect(await rig.repository.listPending()).toHaveLength(1);
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 1 } });
  });

  it('does nothing when there is no set being applied', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);

    await rig.changes.resume();

    expect((await rig.repository.getOpenSet())?.status).toBe('pending');
    expect(rig.published).toEqual([]);
  });
});
