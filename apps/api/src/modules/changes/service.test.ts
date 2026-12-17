import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  type Author,
  type ModInstallIntent,
  type ModRemoveIntent,
  type SandboxSetIntent,
} from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../../platform/clock';
import { ControllerSimulator } from '../../platform/controller-client/simulator/simulator';
import { type SimulatorScenario } from '../../platform/config';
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
import { type ConfigFileName, type ServerFiles } from './ports';
import { createChangesRepository } from './repository';
import { readLuaSample } from '../../test-support/lua-samples';
import { validateChanges } from '../world';
import { createChangesService, type ChangesService } from './service';

const START = new Date('2026-12-09T12:00:00.000Z');
const ANA = { kind: 'user', id: 1, name: 'Ana' } satisfies Author;
const BIA = { kind: 'user', id: 2, name: 'Bia' } satisfies Author;
const NAMES: Record<number, string> = { 1: 'Ana', 2: 'Bia' };
const INI = [
  'Mods=base',
  'Password=senha-senha-senha',
  'WorkshopItems=100',
  'Map=Muldraugh, KY',
  '',
].join('\n');
const SANDBOX = readLuaSample('sandbox-vars.lua');
const WITH_B = INI.replace('Mods=base', 'Mods=base;modB').replace(
  'WorkshopItems=100',
  'WorkshopItems=100;200',
);

const install = (
  workshopId: string,
  modIds: string[],
  requires: string[] = [],
): ModInstallIntent => ({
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
  scenario?: SimulatorScenario;
}

function createRig(options: RigOptions = {}) {
  const clock = createFakeClock(START);
  const simulator = new ControllerSimulator({
    clock,
    scenario: options.scenario ?? 'normal',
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
  const sandboxPath = path.join(serverDir, 'district_SandboxVars.lua');
  writeFileSync(sandboxPath, SANDBOX);
  const sandboxCopiesDir = path.join(dataDir, 'file-copies', 'sandboxVars');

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
  // What a test does to one file just before it is replaced, and the writes that must fail.
  const beforeReplaceFile: Partial<Record<ConfigFileName, () => void>> = {};
  const failWrite: { name?: ConfigFileName } = {};
  const written: ConfigFileName[] = [];
  const read: ConfigFileName[] = [];
  const files: ServerFiles = {
    readConfigFile: (name) => {
      read.push(name);
      return realFiles.readConfigFile(name);
    },
    snapshot: (name, reason) => {
      calls.push('files.snapshot');
      return realFiles.snapshot(name, reason);
    },
    replaceConfigFile: async (name, change) => {
      calls.push(`files.replace running=${String((await simulator.getState()).running)}`);
      const run = beforeReplace.run;
      beforeReplace.run = undefined;
      run?.();
      const forFile = beforeReplaceFile[name];
      beforeReplaceFile[name] = undefined;
      forFile?.();
      if (failWrite.name === name) {
        failWrite.name = undefined;
        throw new AppError('FILE_WRITE_FAILED', 'The file could not be written');
      }
      const result = await realFiles.replaceConfigFile(name, change);
      written.push(name);
      return result;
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
  const operationsRepository = createOperationsRepository(database.db);
  const repository = createChangesRepository(database.db, { clock, logger: captured.logger });
  const changes: ChangesService = createChangesService({
    repository,
    files,
    users: {
      usernamesOf: (ids) => Promise.resolve(new Map(ids.map((id) => [id, NAMES[id] ?? '']))),
    },
    cycle: operationsRepository,
    controller,
    supervisor,
    executor: {
      runExclusive: (kind, requester, steps) => executor.runExclusive(kind, requester, steps),
      recover: (requester, restore) => executor.recover(requester, restore),
    },
    activity,
    events,
    logger: captured.logger,
    validateSandbox: validateChanges,
  });
  const executor: Executor = createExecutor({
    controller,
    supervisor,
    backupLock,
    operations: operationsRepository,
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
    beforeReplaceFile,
    failWrite,
    read,
    written,
    sandboxText: () => readFileSync(sandboxPath, 'utf8'),
    writeSandbox: (text: string) => writeFileSync(sandboxPath, text),
    sandboxCopies: () => {
      try {
        return readdirSync(sandboxCopiesDir).length;
      } catch {
        return 0;
      }
    },
    advance,
    advanceUntil,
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

    expect(result).toEqual({
      result: 'applied',
      changeId: 1,
      warnings: [],
      copyCreatedAt: expect.any(String) as string,
    });
    expect(Number.isNaN(Date.parse(result.copyCreatedAt ?? ''))).toBe(false);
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
    expect(pending.map((change) => change.intent)).toMatchObject([
      { workshopId: '300' },
      { workshopId: '400' },
    ]);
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

  it('does not take sandbox.set yet: the options of the world have their own task', async () => {
    const rig = createRig();
    await rig.bootToOn();
    const sandbox: SandboxSetIntent = {
      type: 'sandbox.set',
      key: 'Zombies',
      value: 2,
      expectedPrevious: 4,
      name: 'População de zumbis',
      valueText: 'Muito alta',
      previousText: 'Normal',
    };

    const error = await failure(rig.changes.submit(sandbox, ANA));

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

const sandbox = (
  key: string,
  value: SandboxSetIntent['value'],
  expectedPrevious: SandboxSetIntent['value'],
): SandboxSetIntent => ({
  type: 'sandbox.set',
  key,
  value,
  expectedPrevious,
  name: `Opção ${key}`,
  valueText: String(value),
  previousText: String(expectedPrevious),
});

const OPERATION = { operationId: 1, kind: 'write', requestedBy: ANA } as const;

function changedLines(before: string, after: string): string[] {
  const a = before.split('\n');
  const b = after.split('\n');
  expect(b).toHaveLength(a.length);
  return a.flatMap((line, index) =>
    line === b[index] ? [] : [`${line.trim()} -> ${b[index]?.trim()}`],
  );
}

const appliedKeys = async (rig: Rig) =>
  (await rig.repository.listAppliedSets(null)).flatMap((set) => set.appliedKeys);

describe('applyPending with the options of the world', () => {
  it('changes only that value of the SandboxVars.lua, with a copy, and keeps the literals', async () => {
    const rig = createRig();
    // The district.ini is not even read when nothing in the group is about it.
    rig.writeIni('');
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    await rig.repository.addChange(sandbox('HoursForCorpseRemoval', 72, 216), BIA.id);

    const result = await rig.changes.applyPending(OPERATION);

    expect(changedLines(SANDBOX, rig.sandboxText())).toEqual([
      'Zombies = 4, -> Zombies = 2,',
      'HoursForCorpseRemoval = 216.0, -> HoursForCorpseRemoval = 72.0,',
    ]);
    expect(rig.sandboxCopies()).toBe(1);
    expect(rig.written).toEqual(['sandboxVars']);
    expect(result.copyCreatedAt).toBeInstanceOf(Date);
    expect(await appliedKeys(rig)).toEqual([
      { file: 'sandboxVars', key: 'Zombies', previous: '4', applied: '2' },
      { file: 'sandboxVars', key: 'HoursForCorpseRemoval', previous: '216.0', applied: '72.0' },
    ]);
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('still makes the copy of the restart cycle of the district.ini when only the other file is written', async () => {
    const rig = createRig();
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);

    await rig.changes.applyPending(OPERATION, { snapshot: true });

    expect(rig.written).toEqual(['sandboxVars']);
    expect(rig.sandboxCopies()).toBe(1);
    expect(rig.copies()).toBe(1);
  });

  it('writes the district.ini first and then the SandboxVars.lua, one copy of each', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(sandbox('ZombieMigrate', false, true), BIA.id);

    await rig.changes.applyPending(OPERATION);

    expect(rig.written).toEqual(['serverIni', 'sandboxVars']);
    expect(rig.iniText()).toBe(WITH_B);
    expect(rig.sandboxText()).toBe(
      SANDBOX.replace('ZombieMigrate = true', 'ZombieMigrate = false'),
    );
    expect(rig.copies()).toBe(1);
    expect(rig.sandboxCopies()).toBe(1);
  });

  it('says in the Atividade which options changed, with short texts', async () => {
    const rig = createRig();
    const long = 'x'.repeat(100);
    await rig.repository.addChange(
      { ...sandbox('Zombies', 2, 4), name: long, valueText: long, previousText: long },
      BIA.id,
    );

    await rig.changes.applyPending(OPERATION);

    const [entry] = activityOf(rig, 'changes.applied');
    expect(entry?.details).toMatchObject({
      keys: [],
      mods: [],
      settings: [
        { key: 'Zombies', name: 'x'.repeat(40), before: 'x'.repeat(40), after: 'x'.repeat(40) },
      ],
    });
  });

  it('keeps the newest of two changes of the same key', async () => {
    const rig = createRig();
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    await rig.repository.addChange(sandbox('Zombies', 5, 4), ANA.id);

    await rig.changes.applyPending(OPERATION);

    expect(rig.sandboxText()).toBe(SANDBOX.replace('Zombies = 4,', 'Zombies = 5,'));
  });

  it('writes nothing, not even a copy, when the value is the one the file already has', async () => {
    const rig = createRig();
    await rig.repository.addChange(sandbox('Zombies', 4, 4), BIA.id);

    const result = await rig.changes.applyPending(OPERATION);

    expect(rig.written).toEqual([]);
    expect(rig.sandboxCopies()).toBe(0);
    expect(result.copyCreatedAt).toBeUndefined();
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('applies a value that changed outside the panel, and tells the Atividade', async () => {
    const rig = createRig();
    await rig.repository.addChange(sandbox('Zombies', 2, 3), BIA.id);

    await rig.changes.applyPending(OPERATION);

    expect(rig.sandboxText()).toBe(SANDBOX.replace('Zombies = 4,', 'Zombies = 2,'));
    expect(activityOf(rig, 'changes.outside_edit')).toEqual([
      expect.objectContaining({ details: { operationId: 1, keys: ['Zombies'] } }),
    ]);
  });

  it('does not tell it when only the way of writing the number is different', async () => {
    const rig = createRig();
    await rig.repository.addChange(sandbox('HoursForCorpseRemoval', 72, 216), BIA.id);
    await rig.repository.addChange(sandbox('FoodLootNew', 1.5, 0.8), BIA.id);

    await rig.changes.applyPending(OPERATION);

    expect(activityOf(rig, 'changes.outside_edit')).toEqual([]);
  });

  it.each([
    [
      'a value above the limit of the file now',
      sandbox('ZombieConfig.PopulationPeakDay', 999, 28),
      'max',
    ],
    ['an option that is gone', sandbox('Gone', 1, 1), 'unknown'],
    ['a value of another type', sandbox('Zombies', 'two', 4), 'type'],
  ])('refuses %s, writes nothing and keeps the group pending', async (_name, intent, reason) => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(intent, BIA.id);

    const error = await failure(rig.changes.applyPending(OPERATION));

    expect(error.code).toBe('PENDING_CHANGES_INVALID');
    expect(error.details).toEqual({ problems: [{ key: intent.key, reason }] });
    expect(rig.written).toEqual([]);
    expect(rig.iniText()).toBe(INI);
    expect((await rig.repository.getOpenSet())?.status).toBe('pending');
  });

  it('says the file is invalid, without values, when the SandboxVars.lua cannot be read safely', async () => {
    const rig = createRig();
    rig.writeSandbox('SandboxVars = {\n    Password = "senha-senha-senha" .. "x",\n}\n');
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);

    const error = await failure(rig.changes.applyPending(OPERATION));

    expect(error.code).toBe('SANDBOX_VARS_INVALID');
    expect(JSON.stringify([error.message, error.details])).not.toContain('senha-senha-senha');
    expect(rig.written).toEqual([]);
  });

  it('writes neither file with the container running', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    await rig.simulator.start();

    const error = await failure(rig.changes.applyPending(OPERATION));

    expect(error.code).toBe('SERVER_NOT_STOPPED');
    expect(rig.written).toEqual([]);
    expect(rig.sandboxText()).toBe(SANDBOX);
    expect(rig.iniText()).toBe(INI);
  });

  it('reads again and writes when the district.ini changed after it was read', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    rig.beforeReplaceFile.serverIni = () => rig.writeIni(`${INI}# edited by the game\n`);

    await rig.changes.applyPending(OPERATION);

    expect(rig.iniText()).toContain('# edited by the game');
    expect(rig.iniText()).toContain('Mods=base;modB');
    expect(rig.sandboxText()).toContain('Zombies = 2,');
    expect(rig.written).toEqual(['serverIni', 'sandboxVars']);
  });

  it('reads again and writes when the SandboxVars.lua changed after it was read', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    rig.beforeReplaceFile.sandboxVars = () =>
      rig.writeSandbox(SANDBOX.replace('ZombieMigrate = true', 'ZombieMigrate = false'));

    await rig.changes.applyPending(OPERATION);

    expect(rig.sandboxText()).toContain('ZombieMigrate = false');
    expect(rig.sandboxText()).toContain('Zombies = 2,');
    // The district.ini was written once, in the first attempt.
    expect(rig.written).toEqual(['serverIni', 'sandboxVars']);
    expect(rig.iniText()).toBe(WITH_B);
    const keys = await appliedKeys(rig);
    expect(keys.find((key) => key.key === 'Mods')).toMatchObject({ previous: 'base' });
    expect(keys.find((key) => key.key === 'Zombies')).toMatchObject({
      previous: '4',
      applied: '2',
    });
  });

  it('fails with FILE_CHANGED when a file changes again on the second attempt too', async () => {
    const rig = createRig();
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    let count = 0;
    const touch = () => {
      count += 1;
      rig.writeSandbox(`${rig.sandboxText()}-- edit ${count}\n`);
      rig.beforeReplaceFile.sandboxVars = count < 2 ? touch : undefined;
    };
    rig.beforeReplaceFile.sandboxVars = touch;

    const error = await failure(rig.changes.applyPending(OPERATION));

    expect(error.code).toBe('FILE_CHANGED');
    expect(rig.written).toEqual([]);
    expect((await rig.repository.getOpenSet())?.status).toBe('pending');
  });
});

describe('a write that stops between the two files', () => {
  it('keeps the first file written and the group applying, and the next attempt finishes it', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    rig.failWrite.name = 'sandboxVars';

    const error = await failure(rig.changes.applyPending(OPERATION));

    expect(error.code).toBe('FILE_WRITE_FAILED');
    expect(rig.iniText()).toBe(WITH_B);
    expect(rig.sandboxText()).toBe(SANDBOX);
    const open = await rig.repository.getOpenSet();
    expect(open?.status).toBe('applying');
    expect(open?.appliedKeys?.map((key) => `${key.file}:${key.key}`)).toEqual([
      'serverIni:Mods',
      'serverIni:WorkshopItems',
      'sandboxVars:Zombies',
    ]);

    await rig.changes.applyPending({ ...OPERATION, operationId: 2 });

    expect(rig.sandboxText()).toBe(SANDBOX.replace('Zombies = 4,', 'Zombies = 2,'));
    expect(rig.written).toEqual(['serverIni', 'sandboxVars']);
    expect(await rig.repository.getOpenSet()).toBeNull();
    // The undo still has the value of before the first attempt.
    expect(await appliedKeys(rig)).toEqual([
      { file: 'serverIni', key: 'Mods', previous: 'base', applied: 'base;modB' },
      { file: 'serverIni', key: 'WorkshopItems', previous: '100', applied: '100;200' },
      { file: 'sandboxVars', key: 'Zombies', previous: '4', applied: '2' },
    ]);
  });

  it('goes back to pending when the first file is the one that fails: nothing was written', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    rig.failWrite.name = 'serverIni';

    const error = await failure(rig.changes.applyPending(OPERATION));

    expect(error.code).toBe('FILE_WRITE_FAILED');
    expect(rig.written).toEqual([]);
    expect(await rig.repository.getOpenSet()).toMatchObject({
      status: 'pending',
      appliedKeys: null,
    });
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

  const sandboxKey = {
    file: 'sandboxVars',
    key: 'Zombies',
    previous: '4',
    applied: '2',
  } as const;

  async function leaveApplyingBoth(rig: Rig) {
    await rig.repository.addChange(installB(), BIA.id);
    const { setId } = await rig.repository.addChange(sandbox('Zombies', 2, 4), BIA.id);
    await rig.repository.markApplying(setId, [keys[0], sandboxKey], 7);
    return setId;
  }

  it('closes the set when both files already have what was going to be written', async () => {
    const rig = createRig();
    rig.writeIni(WITH_B);
    rig.writeSandbox(SANDBOX.replace('Zombies = 4,', 'Zombies = 2,'));
    await leaveApplyingBoth(rig);

    await rig.changes.resume();

    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('takes the set back to pending, keeping nothing, when neither file was written', async () => {
    const rig = createRig();
    const setId = await leaveApplyingBoth(rig);

    await rig.changes.resume();

    expect(await rig.repository.getOpenSet()).toMatchObject({
      id: setId,
      status: 'pending',
      appliedKeys: null,
    });
  });

  it('keeps the keys of the file that was written when only the first one was', async () => {
    const rig = createRig();
    rig.writeIni(WITH_B);
    await leaveApplyingBoth(rig);

    await rig.changes.resume();

    expect(await rig.repository.getOpenSet()).toMatchObject({
      status: 'pending',
      appliedKeys: [keys[0]],
    });

    // The next attempt writes the other file and keeps the value of before.
    await rig.changes.applyPending(OPERATION);
    expect(rig.written).toEqual(['sandboxVars']);
    expect(await appliedKeys(rig)).toEqual([
      keys[0],
      expect.objectContaining({ file: 'sandboxVars', key: 'Zombies', previous: '4', applied: '2' }),
    ]);
  });

  it('counts a number written another way as the same value', async () => {
    const rig = createRig();
    rig.writeSandbox(
      SANDBOX.replace('HoursForCorpseRemoval = 216.0,', 'HoursForCorpseRemoval = 72,'),
    );
    const { setId } = await rig.repository.addChange(
      sandbox('HoursForCorpseRemoval', 72, 216),
      BIA.id,
    );
    await rig.repository.markApplying(
      setId,
      [{ file: 'sandboxVars', key: 'HoursForCorpseRemoval', previous: '216.0', applied: '72.0' }],
      7,
    );

    await rig.changes.resume();

    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('does nothing when there is no set being applied', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);

    await rig.changes.resume();

    expect((await rig.repository.getOpenSet())?.status).toBe('pending');
    expect(rig.published).toEqual([]);
  });
});

const BIA_AUTHOR = { kind: 'user', id: 2, name: 'Bia' };
const remove = (workshopId: string): ModRemoveIntent => ({
  type: 'mod.remove',
  workshopId,
  title: `Example ${workshopId}`,
  modIds: [`mod${workshopId}`],
  maps: [],
});
const activityOf = (rig: Rig, action: string) =>
  rig.recorded.filter((entry) => entry.action === action);

describe('pending changes of two people', () => {
  it('warns that the other person has pending changes, and creates the change', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(install('300', ['modC']), BIA);

    const result = await rig.changes.submit(installB(), ANA);

    expect(result).toEqual({
      result: 'pending',
      changeId: 2,
      warnings: [{ code: 'OTHER_USER_PENDING', authors: [BIA_AUTHOR] }],
    });
    expect(await rig.repository.listPending()).toHaveLength(2);
  });

  it('does not warn about the own pending changes', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(install('300', ['modC']), ANA);

    const result = await rig.changes.submit(installB(), ANA);

    expect(result.warnings).toEqual([]);
  });

  it('refuses the same target of another person, saying who has it, and creates nothing', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    const error = await failure(rig.changes.submit(installB(), ANA));

    expect(error.code).toBe('CHANGE_CONFLICT');
    expect(error.details).toEqual({ changeId: 1, author: BIA_AUTHOR });
    expect(await rig.repository.listPending()).toHaveLength(1);
    expect(activityOf(rig, 'changes.replaced')).toEqual([]);
  });

  it('refuses a removal over the pending install of another person', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    const error = await failure(rig.changes.submit(remove('200'), ANA));

    expect(error.code).toBe('CHANGE_CONFLICT');
    expect(await rig.repository.listPending()).toHaveLength(1);
  });

  it('takes the place of the other person with replace, and records both authors', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    const result = await rig.changes.submit(installB(), ANA, undefined, { replace: true });

    expect(result).toEqual({ result: 'pending', changeId: 2, warnings: [] });
    expect(await rig.repository.getChange(1)).toMatchObject({
      status: 'discarded',
      resolvedByUserId: 1,
      replacedBy: 2,
    });
    expect((await rig.repository.listPending()).map((change) => change.id)).toEqual([2]);
    expect(activityOf(rig, 'changes.replaced')).toEqual([
      {
        actor: 1,
        action: 'changes.replaced',
        details: {
          replaced: {
            id: 1,
            workshopId: '200',
            type: 'mod.install',
            title: 'Example 200',
            authorId: 2,
          },
          replacedBy: {
            id: 2,
            workshopId: '200',
            type: 'mod.install',
            title: 'Example 200',
            authorId: 1,
          },
        },
      },
    ]);
  });

  it('lets the last request of the same person win, without a conflict', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), ANA);

    const result = await rig.changes.submit({ ...installB(), title: 'Other title' }, ANA);

    expect(result.result).toBe('pending');
    const pending = await rig.repository.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0]?.intent).toMatchObject({ title: 'Other title' });
    expect(await rig.repository.getChange(1)).toMatchObject({ status: 'discarded', replacedBy: 2 });
    expect(activityOf(rig, 'changes.replaced')).toEqual([]);
  });

  it('only takes back the install when the same person removes what it was going to add', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), ANA);

    const result = await rig.changes.submit(remove('200'), ANA);

    expect(result).toEqual({ result: 'discarded', changeId: 1, warnings: [] });
    expect(await rig.repository.listPending()).toEqual([]);
    expect(await rig.repository.getChange(2)).toBeNull();
    expect(activityOf(rig, 'changes.discarded')).toHaveLength(1);
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 0 } });
  });

  it('refuses the conflict before taking the slot when the server is off', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(installB(), BIA.id);

    const error = await failure(rig.changes.submit(installB(), ANA));

    expect(error.code).toBe('CHANGE_CONFLICT');
    expect(rig.calls).toEqual([]);
    expect(rig.executor.currentOperation()).toBeNull();
  });

  it('applies with the server off, and tells that the other person had pending changes', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(install('300', ['modC']), BIA.id);

    const result = await rig.changes.submit(installB(), ANA);

    expect(result.result).toBe('applied');
    expect(result.warnings).toEqual([{ code: 'OTHER_USER_PENDING', authors: [BIA_AUTHOR] }]);
  });

  it('keeps two requests from adding the same target at once', async () => {
    const rig = createRig();
    await rig.bootToOn();

    const results = await Promise.allSettled([
      rig.changes.submit(installB(), ANA),
      rig.changes.submit(installB(), BIA),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(await rig.repository.listPending()).toHaveLength(1);
  });
});

// A file with twenty integer options, Opt01 to Opt20, from 0 to 100, all at 1.
const optionKeys = Array.from(
  { length: 20 },
  (_, index) => `Opt${String(index + 1).padStart(2, '0')}`,
);
const TWENTY = `SandboxVars = {\n${optionKeys
  .map((key) => `    -- Min: 0 Max: 100 Default: 1\n    ${key} = 1,\n`)
  .join('')}}\n`;
const settingsTo = (value: number) => optionKeys.map((key) => sandbox(key, value, 1));

describe('submitMany with the server on', () => {
  it('keeps twenty options as pending in one set, with one event and one line of the Atividade', async () => {
    const rig = createRig();
    await rig.bootToOn();
    const before = rig.published.length;

    const result = await rig.changes.submitMany(settingsTo(5), ANA);

    expect(result).toEqual({
      result: 'pending',
      changeIds: Array.from({ length: 20 }, (_, index) => index + 1),
      warnings: [],
    });
    const pending = await rig.repository.listPending();
    expect(pending).toHaveLength(20);
    expect(new Set(pending.map((change) => change.changeSetId)).size).toBe(1);
    expect(rig.published.length - before).toBe(1);
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 20 } });

    const [entry, ...rest] = activityOf(rig, 'changes.created');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actor: 1, details: { type: 'sandbox.set', count: 20 } });
    expect((entry?.details?.settings as unknown[])[0]).toEqual({
      key: 'Opt01',
      name: 'Opção Opt01',
      before: '1',
      after: '5',
    });
    expect(entry?.details?.settings).toHaveLength(15);
    expect(writes(rig)).toEqual([]);
  });

  it('warns that the other person has pending changes', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.repository.addChange(sandbox('Other', 2, 1), BIA.id);

    const result = await rig.changes.submitMany(settingsTo(5).slice(0, 2), ANA);

    expect(result.warnings).toEqual([{ code: 'OTHER_USER_PENDING', authors: [BIA_AUTHOR] }]);
  });

  it('refuses all of it when two of the twenty are with the other person, and creates nothing', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.repository.addChange(sandbox('Opt03', 9, 1), BIA.id);
    await rig.repository.addChange(sandbox('Opt07', 'abc', 1), BIA.id);

    const error = await failure(rig.changes.submitMany(settingsTo(5), ANA));

    expect(error.code).toBe('CHANGE_CONFLICT');
    expect(error.details).toEqual({
      conflicts: [
        { key: 'Opt03', author: BIA_AUTHOR, changeId: 1, value: 9 },
        { key: 'Opt07', author: BIA_AUTHOR, changeId: 2, value: 'abc' },
      ],
    });
    expect(await rig.repository.listPending()).toHaveLength(2);
    expect(activityOf(rig, 'changes.created')).toEqual([]);
  });

  it('takes the place of both with replace, and records each replaced one with its author', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.repository.addChange(sandbox('Opt03', 9, 1), BIA.id);
    await rig.repository.addChange(sandbox('Opt07', 8, 1), BIA.id);

    const result = await rig.changes.submitMany(settingsTo(5), ANA, undefined, {
      replace: ['sandbox:Opt03', 'sandbox:Opt07'],
    });

    expect(result.result).toBe('pending');
    expect(result.warnings).toEqual([]);
    expect(await rig.repository.getChange(1)).toMatchObject({
      status: 'discarded',
      resolvedByUserId: 1,
    });
    expect((await rig.repository.listPending()).filter((c) => c.authorUserId === BIA.id)).toEqual(
      [],
    );
    const replaced = activityOf(rig, 'changes.replaced');
    expect(replaced.map((entry) => entry.details)).toEqual([
      {
        replaced: expect.objectContaining({ key: 'Opt03', authorId: 2 }) as unknown,
        replacedBy: expect.objectContaining({ key: 'Opt03', authorId: 1 }) as unknown,
      },
      {
        replaced: expect.objectContaining({ key: 'Opt07', authorId: 2 }) as unknown,
        replacedBy: expect.objectContaining({ key: 'Opt07', authorId: 1 }) as unknown,
      },
    ]);
  });

  it('refuses the key that is not in replace, even when another one is', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.repository.addChange(sandbox('Opt03', 9, 1), BIA.id);
    await rig.repository.addChange(sandbox('Opt07', 8, 1), BIA.id);

    const error = await failure(
      rig.changes.submitMany(settingsTo(5), ANA, undefined, { replace: ['sandbox:Opt03'] }),
    );

    expect(error.details).toEqual({
      conflicts: [expect.objectContaining({ key: 'Opt07', changeId: 2 })],
    });
    expect(await rig.repository.listPending()).toHaveLength(2);
  });

  it('replaces the pending change of the same person without a line in the Atividade', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.repository.addChange(sandbox('Opt03', 9, 1), ANA.id);

    await rig.changes.submitMany([sandbox('Opt03', 5, 1)], ANA);

    expect(await rig.repository.getChange(1)).toMatchObject({ status: 'discarded', replacedBy: 2 });
    expect((await rig.repository.listPending()).map((change) => change.id)).toEqual([2]);
    expect(activityOf(rig, 'changes.replaced')).toEqual([]);
  });

  it('lets only one of two people who ask for the same key at the same time', async () => {
    const rig = createRig();
    await rig.bootToOn();

    const results = await Promise.allSettled([
      rig.changes.submitMany(settingsTo(5), ANA),
      rig.changes.submitMany(settingsTo(6).slice(0, 3), BIA),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    const [, second] = results;
    expect((second as PromiseRejectedResult).reason).toMatchObject({ code: 'CHANGE_CONFLICT' });
    expect(await rig.repository.listPending()).toHaveLength(20);
  });

  it.each([
    ['no change', [] as SandboxSetIntent[]],
    ['the same key twice', [sandbox('Opt01', 5, 1), sandbox('Opt01', 6, 1)]],
    ['a change that is not valid', [{ ...sandbox('Opt01', 5, 1), name: '' }]],
    ['more than 400 changes', Array.from({ length: 401 }, (_, i) => sandbox(`K${i}`, 1, 1))],
  ])('refuses a request with %s', async (_name, intents) => {
    const rig = createRig();
    await rig.bootToOn();

    const error = await failure(rig.changes.submitMany(intents, ANA));

    expect(error.code).toBe('VALIDATION_ERROR');
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('is only for a person', async () => {
    const rig = createRig();
    await rig.bootToOn();

    const error = await failure(
      rig.changes.submitMany([sandbox('Opt01', 5, 1)], { kind: 'system' }),
    );

    expect(error.code).toBe('FORBIDDEN');
  });

  it('does not take the pending changes of a set that is being applied', async () => {
    const rig = createRig();
    await rig.bootToOn();
    const { setId } = await rig.repository.addChange(sandbox('Opt03', 9, 1), BIA.id);
    await rig.repository.markApplying(setId, [], 5);

    const error = await failure(rig.changes.submitMany([sandbox('Opt01', 5, 1)], ANA));

    expect(error.code).toBe('CONFLICT');
  });
});

describe('submitMany with the server off', () => {
  it('writes twenty options in one operation and one copy, and applies all of them', async () => {
    const rig = createRig();
    rig.writeSandbox(TWENTY);
    await rig.start();

    const result = await rig.changes.submitMany(settingsTo(5), ANA, '203.0.113.9');

    expect(result).toEqual({
      result: 'applied',
      changeIds: Array.from({ length: 20 }, (_, index) => index + 1),
      warnings: [],
      copyCreatedAt: expect.any(String) as string,
    });
    expect(rig.sandboxText()).toBe(TWENTY.replaceAll('= 1,', '= 5,'));
    expect(rig.written).toEqual(['sandboxVars']);
    expect(rig.sandboxCopies()).toBe(1);
    expect(await rig.repository.listPending()).toEqual([]);
    expect(await rig.repository.getOpenSet()).toBeNull();

    const [applied, ...rest] = activityOf(rig, 'changes.applied');
    expect(rest).toEqual([]);
    expect(applied?.details).toMatchObject({ operationId: 1, changes: 20 });
    expect(activityOf(rig, 'changes.created')).toHaveLength(1);
  });

  it('refuses a conflict before it takes the slot: no operation, nothing written', async () => {
    const rig = createRig();
    rig.writeSandbox(TWENTY);
    await rig.start();
    await rig.repository.addChange(sandbox('Opt03', 9, 1), BIA.id);
    await rig.repository.addChange(sandbox('Opt07', 8, 1), BIA.id);

    const error = await failure(rig.changes.submitMany(settingsTo(5), ANA));

    expect(error.code).toBe('CHANGE_CONFLICT');
    expect(error.details).toMatchObject({ conflicts: [{ key: 'Opt03' }, { key: 'Opt07' }] });
    expect(rig.executor.currentOperation()).toBeNull();
    expect(rig.written).toEqual([]);
    expect(await rig.repository.listPending()).toHaveLength(2);
    expect(activityOf(rig, 'changes.applied')).toEqual([]);
  });

  it('writes what takes the place of the other person, with replace', async () => {
    const rig = createRig();
    rig.writeSandbox(TWENTY);
    await rig.start();
    await rig.repository.addChange(sandbox('Opt03', 9, 1), BIA.id);

    const result = await rig.changes.submitMany(settingsTo(5).slice(0, 5), ANA, undefined, {
      replace: ['sandbox:Opt03'],
    });

    expect(result.result).toBe('applied');
    expect(rig.sandboxText()).toContain('Opt03 = 5,');
    expect(activityOf(rig, 'changes.replaced')).toHaveLength(1);
    expect(await rig.repository.listPending()).toEqual([]);
  });

  it('applies without writing when the value is the one of the file, over a pending of the same person', async () => {
    const rig = createRig();
    await rig.start();
    await rig.repository.addChange(sandbox('Zombies', 2, 4), ANA.id);

    const result = await rig.changes.submitMany([sandbox('Zombies', 4, 4)], ANA);

    expect(result.result).toBe('applied');
    expect(rig.written).toEqual([]);
    expect(rig.sandboxCopies()).toBe(0);
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('saves nothing when a value is refused by the file: the changes are discarded', async () => {
    const rig = createRig();
    rig.writeSandbox(TWENTY);
    await rig.start();

    const error = await failure(
      rig.changes.submitMany([sandbox('Opt01', 5, 1), sandbox('Opt02', 101, 1)], ANA),
    );

    expect(error.code).toBe('PENDING_CHANGES_INVALID');
    expect(rig.written).toEqual([]);
    expect(await rig.repository.listPending()).toEqual([]);
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 0 } });
  });

  it('writes nothing when the supervisor says off but the container is running', async () => {
    const rig = createRig();
    await rig.start();
    await rig.simulator.start();

    const error = await failure(rig.changes.submitMany([sandbox('Zombies', 2, 4)], ANA));

    expect(error.code).toBe('SERVER_NOT_STOPPED');
    expect(rig.written).toEqual([]);
    expect(await rig.repository.listPending()).toEqual([]);
    expect(await rig.repository.getOpenSet()).toBeNull();
  });
});

describe('discarding the changes of the Mundo', () => {
  async function pendingOptions(rig: Rig) {
    await rig.bootToOn();
    await rig.changes.submitMany(
      [sandbox('Zombies', 2, 4), sandbox('ZombieConfig.PopulationMultiplier', 1.6, 0.65)],
      BIA,
    );
  }

  it('discards one, and the Atividade says the name of the option and the author', async () => {
    const rig = createRig();
    await pendingOptions(rig);

    await rig.changes.discard(1, ANA);

    expect((await rig.repository.listPending()).map((change) => change.id)).toEqual([2]);
    expect(activityOf(rig, 'changes.discarded')).toEqual([
      {
        actor: 1,
        action: 'changes.discarded',
        details: {
          count: 1,
          changes: [
            {
              id: 1,
              key: 'Zombies',
              type: 'sandbox.set',
              title: 'Opção Zombies',
              authorId: 2,
            },
          ],
        },
      },
    ]);
  });

  it('discards the derived change alone', async () => {
    const rig = createRig();
    await pendingOptions(rig);

    await rig.changes.discard(2, ANA);

    expect((await rig.repository.listPending()).map((change) => change.id)).toEqual([1]);
  });

  it('discards all, in one line', async () => {
    const rig = createRig();
    await pendingOptions(rig);

    expect(await rig.changes.discardAll(ANA)).toBe(2);

    expect(await rig.repository.getOpenSet()).toBeNull();
    expect(activityOf(rig, 'changes.discarded')).toHaveLength(1);
  });

  it('does not discard while the set is being applied', async () => {
    const rig = createRig();
    await pendingOptions(rig);
    const open = await rig.repository.getOpenSet();
    await rig.repository.markApplying(open?.id ?? 0, [], 5);

    expect((await failure(rig.changes.discard(1, ANA))).code).toBe('CHANGE_NOT_PENDING');
    expect((await failure(rig.changes.discardAll(ANA))).code).toBe('CHANGE_NOT_PENDING');
    expect(await rig.repository.listPending()).toHaveLength(2);
  });
});

describe('installsOf', () => {
  it('gives the last install intent of each item, waiting or applied', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(install('300', ['modC']), BIA);
    await rig.changes.submit(installB(), ANA);

    const found = await rig.changes.installsOf(['300', installB().workshopId, '999']);

    expect([...found.keys()].sort()).toEqual([installB().workshopId, '300'].sort());
    expect(found.get('300')).toEqual(install('300', ['modC']));
  });

  it('is empty for a removal and for no items', async () => {
    const rig = createRig();
    await rig.bootToOn();

    expect(await rig.changes.installsOf([])).toEqual(new Map());
  });
});

describe('sandboxOverview', () => {
  const sandbox = (key: string, value: number): SandboxSetIntent => ({
    type: 'sandbox.set',
    key,
    value,
    expectedPrevious: 4,
    name: 'Opção de exemplo',
    valueText: String(value),
    previousText: '4',
  });

  it('is empty when nobody asked for a change of the world', async () => {
    const rig = createRig();
    await rig.repository.addChange(installB(), BIA.id);

    const overview = await rig.changes.sandboxOverview();

    expect(overview.pending.size).toBe(0);
    expect(overview.lastChange.size).toBe(0);
  });

  it('gives the pending change of anyone and the last applied one, by key, with the author', async () => {
    const rig = createRig();
    const done = await rig.repository.addChange(sandbox('Zombies', 2), ANA.id);
    await rig.repository.markApplying(done.setId, [], 1);
    await rig.repository.markApplied(done.setId, 1);
    await rig.advance(60_000);
    const waiting = await rig.repository.addChange(
      sandbox('ZombieConfig.PopulationMultiplier', 1.2),
      BIA.id,
    );
    await rig.repository.addChange(installB(), BIA.id);

    const overview = await rig.changes.sandboxOverview();

    expect([...overview.pending.keys()]).toEqual(['ZombieConfig.PopulationMultiplier']);
    expect(overview.pending.get('ZombieConfig.PopulationMultiplier')).toEqual({
      changeId: waiting.changeId,
      value: 1.2,
      author: BIA,
      createdAt: new Date(START.getTime() + 60_000).toISOString(),
    });
    expect([...overview.lastChange.keys()]).toEqual(['Zombies']);
    expect(overview.lastChange.get('Zombies')).toEqual({
      author: ANA,
      at: START.toISOString(),
    });
  });
});

describe('list and discard', () => {
  it('lists the pending changes with author and date', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(install('300', ['modC']), BIA);
    await rig.changes.submit(installB(), ANA);

    const list = await rig.changes.list();

    expect(list).toEqual([
      {
        id: 1,
        intent: install('300', ['modC']),
        author: BIA_AUTHOR,
        createdAt: expect.stringMatching(/^2026-12-09T/) as string,
      },
      {
        id: 2,
        intent: installB(),
        author: { kind: 'user', id: 1, name: 'Ana' },
        createdAt: expect.stringMatching(/^2026-12-09T/) as string,
      },
    ]);
  });

  it('discards one, records who did it and whose it was, and says it was published', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);

    await rig.changes.discard(1, ANA);

    expect(await rig.repository.listPending()).toEqual([]);
    expect(await rig.repository.getChange(1)).toMatchObject({
      status: 'discarded',
      resolvedByUserId: 1,
    });
    expect(activityOf(rig, 'changes.discarded')).toEqual([
      {
        actor: 1,
        action: 'changes.discarded',
        details: {
          count: 1,
          changes: [
            {
              id: 1,
              workshopId: '200',
              type: 'mod.install',
              title: 'Example 200',
              authorId: 2,
            },
          ],
        },
      },
    ]);
    expect(rig.published.at(-1)).toEqual({ type: 'changes', data: { pendingCount: 0 } });
    expect(await rig.repository.getOpenSet()).toBeNull();
  });

  it('answers NOT_FOUND for an id that does not exist, and NOT_PENDING for one already discarded', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(installB(), BIA);
    await rig.changes.discard(1, ANA);

    expect((await failure(rig.changes.discard(99, ANA))).code).toBe('NOT_FOUND');
    expect((await failure(rig.changes.discard(1, ANA))).code).toBe('CHANGE_NOT_PENDING');
  });

  it('does not discard while the set is being applied', async () => {
    const rig = createRig();
    await rig.bootToOn();
    const { setId } = await rig.repository.addChange(installB(), BIA.id);
    await rig.repository.markApplying(setId, [], 5);

    expect((await failure(rig.changes.discard(1, ANA))).code).toBe('CHANGE_NOT_PENDING');
    expect((await failure(rig.changes.discardAll(ANA))).code).toBe('CHANGE_NOT_PENDING');
    expect(await rig.repository.listPending()).toHaveLength(1);
  });

  it('discards all of two people in one entry of the Atividade, and closes the set', async () => {
    const rig = createRig();
    await rig.bootToOn();
    await rig.changes.submit(install('300', ['modC']), BIA);
    await rig.changes.submit(installB(), ANA);

    const count = await rig.changes.discardAll(ANA);

    expect(count).toBe(2);
    expect(await rig.repository.listPending()).toEqual([]);
    expect(await rig.repository.getOpenSet()).toBeNull();
    const [entry, ...rest] = activityOf(rig, 'changes.discarded');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actor: 1, details: { count: 2 } });
    expect((entry?.details?.changes as { authorId: number }[]).map((c) => c.authorId)).toEqual([
      2, 1,
    ]);
  });

  it('answers zero, and records nothing, when there is nothing to discard', async () => {
    const rig = createRig();
    await rig.bootToOn();

    expect(await rig.changes.discardAll(ANA)).toBe(0);
    expect(activityOf(rig, 'changes.discarded')).toEqual([]);
  });

  it('keeps the entry of a big discard under the limit of the details', async () => {
    const rig = createRig();
    await rig.bootToOn();
    for (let index = 0; index < 40; index += 1) {
      await rig.changes.submit(
        { ...install(`${1000 + index}`, [`mod${index}`]), title: 'ü'.repeat(200) },
        index % 2 === 0 ? ANA : BIA,
        undefined,
        { replace: true },
      );
    }

    expect(await rig.changes.discardAll(ANA)).toBe(40);
    expect(activityOf(rig, 'changes.discarded')).toHaveLength(1);
  });
});

const installC = () => install('300', ['modC']);
const failureOf = (rig: Rig) => rig.supervisor.state().status === 'failed';

// The server is off, the changes are written at once, and the start does not work.
async function failedStart(rig: Rig, scenario: SimulatorScenario = 'start_fail') {
  await rig.start();
  rig.simulator.setScenario(scenario);
  const outcome = await rig.outcomeOf(await rig.executor.run('start', REQUESTER));
  expect(outcome).toMatchObject({ status: 'failed', errorCode: 'START_FAILED' });
  expect(failureOf(rig)).toBe(true);
}

async function waitForIdle(rig: Rig) {
  for (let round = 0; round < 400 && rig.executor.currentOperation() !== null; round += 1) {
    await rig.advance(2_000);
  }
  expect(rig.executor.currentOperation()).toBeNull();
}

describe('undo', () => {
  async function twoInstallsThenFailure(rig: Rig) {
    await rig.start();
    await rig.changes.submit(installB(), BIA);
    await rig.changes.submit(installC(), ANA);
    expect(rig.iniText()).toContain('Mods=base;modB;modC');
    await failedStart(rig);
  }

  it('shows what would be undone: key names, titles and authors, never values', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);
    await rig.repository.addChange(install('400', ['modD']), BIA.id);

    const preview = await rig.changes.undoPreview();

    expect(preview).toEqual({
      available: true,
      keys: [
        { file: 'serverIni', key: 'Mods' },
        { file: 'serverIni', key: 'WorkshopItems' },
      ],
      changes: [
        {
          id: 1,
          intent: installB(),
          author: BIA_AUTHOR,
          appliedAt: expect.stringMatching(/^2026-12-09T/) as string,
        },
        {
          id: 2,
          intent: installC(),
          author: { kind: 'user', id: 1, name: 'Ana' },
          appliedAt: expect.stringMatching(/^2026-12-09T/) as string,
        },
      ],
      pendingCount: 1,
    });
    expect(JSON.stringify(preview)).not.toContain('senha');
  });

  it('puts the lines back as they were before the first set of the cycle, and starts again', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);
    rig.simulator.setScenario('normal');
    const copiesBefore = rig.copies();
    rig.calls.length = 0;

    const { operationId } = await rig.changes.undo(ANA, '203.0.113.9');
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(operationId).toBeGreaterThan(0);
    expect(rig.iniText()).toBe(INI);
    expect(rig.copies()).toBe(copiesBefore + 1);
    expect(rig.calls).toEqual(['files.replace running=false', 'controller.start']);
    const sets = await rig.repository.listAppliedSets(null);
    expect(sets.map((set) => set.kind)).toEqual(['undo']);
    expect(sets[0]?.appliedKeys.map((key) => key.key)).toEqual(['Mods', 'WorkshopItems']);
    expect((await rig.repository.getChange(1))?.status).toBe('rolled_back');
    expect((await rig.repository.getChange(2))?.status).toBe('rolled_back');
    expect(activityOf(rig, 'changes.undone')).toEqual([
      {
        actor: 1,
        action: 'changes.undone',
        details: { operationId, keys: ['Mods', 'WorkshopItems'], sets: [1, 2], changes: 2 },
      },
    ]);
  });

  it('stops a container that is still running, and never writes with it running', async () => {
    const rig = createRig();
    await rig.start();
    await rig.changes.submit(installB(), ANA);
    rig.simulator.setScenario('hang');
    const handle = await rig.executor.run('start', REQUESTER);
    await rig.advanceUntil(() => failureOf(rig), 30_000);
    expect(await handle.finished).toMatchObject({ status: 'failed' });
    expect((await rig.simulator.getState()).running).toBe(true);
    rig.simulator.setScenario('normal');
    rig.calls.length = 0;

    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(rig.calls).toEqual([
      'controller.stop',
      'files.replace running=false',
      'controller.start',
    ]);
    expect(rig.iniText()).toBe(INI);
  });

  it('restores even a line edited outside, and says so in the Atividade', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);
    rig.writeIni(rig.iniText().replace('Mods=base;modB;modC', 'Mods=base;modB;modC;byHand'));
    rig.simulator.setScenario('normal');

    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(rig.iniText()).toBe(INI);
    expect(activityOf(rig, 'changes.undone')[0]?.details).toMatchObject({ externalEdit: true });
  });

  it('only takes back the cycle after the last start that reached On', async () => {
    const rig = createRig();
    await rig.start();
    await rig.changes.submit(installB(), ANA);
    expect((await rig.outcomeOf(await rig.executor.run('start', REQUESTER))).status).toBe(
      'succeeded',
    );
    await rig.outcomeOf(await rig.executor.run('stop', REQUESTER));
    await rig.changes.submit(installC(), ANA);
    await failedStart(rig);
    rig.simulator.setScenario('normal');

    const preview = await rig.changes.undoPreview();
    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(preview.changes.map((change) => change.id)).toEqual([2]);
    expect(rig.iniText()).toBe(WITH_B);
  });

  it('applies what was pending when it starts again', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);
    await rig.repository.addChange(install('400', ['modD']), BIA.id);
    rig.simulator.setScenario('normal');

    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(rig.iniText()).toBe(
      INI.replace('Mods=base', 'Mods=base;modD').replace('=100', '=100;400'),
    );
    expect(await rig.repository.listPending()).toEqual([]);
  });

  it('does not undo an undo: the server fails again and there is nothing to take back', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);

    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.executor.currentOperation() === null && failureOf(rig));

    expect((await rig.changes.undoPreview()).available).toBe(false);
    expect((await failure(rig.changes.undo(ANA))).code).toBe('NOTHING_TO_UNDO');
  });

  it('has nothing to undo when the failed start came after no change', async () => {
    const rig = createRig();
    await failedStart(rig);

    expect((await rig.changes.undoPreview()).available).toBe(false);
    expect((await failure(rig.changes.undo(ANA))).code).toBe('NOTHING_TO_UNDO');
  });

  it('is only for "Falhou ao ligar": the other states are refused, and nothing changes', async () => {
    const rig = createRig();
    await rig.start();
    await rig.changes.submit(installB(), ANA);

    const off = await failure(rig.changes.undo(ANA));
    expect(off.code).toBe('INVALID_SERVER_STATE');
    expect(off.details).toEqual({ status: 'off' });
    expect((await rig.changes.undoPreview()).available).toBe(false);
    expect(rig.iniText()).toBe(WITH_B);

    await rig.outcomeOf(await rig.executor.run('start', REQUESTER));
    expect((await failure(rig.changes.undo(ANA))).details).toEqual({ status: 'on' });
    expect(rig.iniText()).toBe(WITH_B);
  });

  it('leaves the sets applied, and does not start, when the write fails', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);
    rig.simulator.setScenario('normal');
    rig.beforeReplace.run = () => {
      throw new AppError('FILE_WRITE_FAILED');
    };
    rig.calls.length = 0;

    await rig.changes.undo(ANA);
    await waitForIdle(rig);

    expect(rig.calls).toEqual(['files.replace running=false']);
    expect(rig.iniText()).toContain('Mods=base;modB;modC');
    expect((await rig.repository.listAppliedSets(null)).map((set) => set.kind)).toEqual([
      'normal',
      'normal',
    ]);
    expect(activityOf(rig, 'changes.undone')).toEqual([]);
    expect(failureOf(rig)).toBe(true);
  });

  it('lets one of two people who click together do it, and refuses the other', async () => {
    const rig = createRig();
    await twoInstallsThenFailure(rig);
    rig.simulator.setScenario('normal');

    const results = await Promise.allSettled([rig.changes.undo(ANA), rig.changes.undo(BIA)]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && (rejected.reason as AppError).code).toBe(
      'SERVER_BUSY',
    );
  });
});

describe('undo of the options of the world', () => {
  const sandboxSet = (
    key: string,
    value: number | boolean | string,
    before: number | boolean | string,
  ) => sandbox(key, value, before);

  async function cycleThenFailure(rig: Rig, work: () => Promise<unknown>) {
    await rig.start();
    await work();
    await failedStart(rig);
    rig.simulator.setScenario('normal');
  }

  async function undoAndWait(rig: Rig) {
    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');
  }

  it('puts back the two files, byte for byte, after a cycle with a mod and options', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, async () => {
      await rig.changes.submitMany(
        [
          sandboxSet('Zombies', 2, 4),
          sandboxSet('HoursForCorpseRemoval', 72, 216),
          sandboxSet('ZombieMigrate', false, true),
        ],
        BIA,
      );
      await rig.changes.submit(installB(), ANA);
    });
    expect(rig.sandboxText()).not.toBe(SANDBOX);
    expect(rig.iniText()).not.toBe(INI);
    rig.written.length = 0;

    await undoAndWait(rig);

    expect(rig.iniText()).toBe(INI);
    expect(rig.sandboxText()).toBe(SANDBOX);
    expect(rig.written).toEqual(['serverIni', 'sandboxVars']);
    expect(rig.sandboxCopies()).toBe(2);
    const sets = await rig.repository.listAppliedSets(null);
    expect(sets.map((set) => set.kind)).toEqual(['undo']);
    expect(sets[0]?.appliedKeys.map((key) => `${key.file}:${key.key}`)).toEqual([
      'serverIni:Mods',
      'serverIni:WorkshopItems',
      'sandboxVars:Zombies',
      'sandboxVars:HoursForCorpseRemoval',
      'sandboxVars:ZombieMigrate',
    ]);
  });

  it('restores `1.0` as `1.0`, the literal the file had', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, () =>
      rig.changes.submitMany([sandboxSet('HoursForCorpseRemoval', 72, 216)], ANA),
    );
    expect(rig.sandboxText()).toContain('HoursForCorpseRemoval = 72.0,');

    await undoAndWait(rig);

    expect(rig.sandboxText()).toContain('HoursForCorpseRemoval = 216.0,');
    expect(rig.sandboxText()).toBe(SANDBOX);
  });

  it('does not even read the district.ini when the cycle only changed options', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, () => rig.changes.submitMany([sandboxSet('Zombies', 2, 4)], ANA));
    rig.writeIni('not a valid file for the writer\n');
    rig.read.length = 0;
    rig.written.length = 0;

    await undoAndWait(rig);

    expect(rig.read).toEqual(['sandboxVars']);
    expect(rig.written).toEqual(['sandboxVars']);
    expect(rig.sandboxText()).toBe(SANDBOX);
    expect(rig.iniText()).toBe('not a valid file for the writer\n');
  });

  it('goes back to the value of before the first of two sets of the cycle', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, async () => {
      await rig.changes.submitMany([sandboxSet('Zombies', 2, 4)], ANA);
      await rig.changes.submitMany([sandboxSet('Zombies', 1, 2)], BIA);
    });
    expect(rig.sandboxText()).toContain('Zombies = 1,');

    await undoAndWait(rig);

    expect(rig.sandboxText()).toBe(SANDBOX);
    expect((await rig.repository.getChange(1))?.status).toBe('rolled_back');
    expect((await rig.repository.getChange(2))?.status).toBe('rolled_back');
  });

  it('restores an option edited outside and says so; an option the game took out is listed', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, () =>
      rig.changes.submitMany(
        [sandboxSet('Zombies', 2, 4), sandboxSet('FoodLootNew', 1.5, 0.8)],
        ANA,
      ),
    );
    rig.writeSandbox(
      rig
        .sandboxText()
        .replace('Zombies = 2,', 'Zombies = 3,')
        .replace(/.*FoodLootNew = 1.5,\n/, ''),
    );

    await undoAndWait(rig);

    expect(rig.sandboxText()).toContain('Zombies = 4,');
    expect(rig.sandboxText()).not.toContain('FoodLootNew');
    const [entry] = activityOf(rig, 'changes.undone');
    expect(entry?.details).toMatchObject({
      keys: ['Zombies', 'FoodLootNew'],
      settings: [
        { key: 'Zombies', name: 'Opção Zombies' },
        { key: 'FoodLootNew', name: 'Opção FoodLootNew' },
      ],
      skipped: [{ key: 'FoodLootNew', reason: 'missing' }],
      externalEdit: true,
    });
    expect(JSON.stringify(entry?.details)).not.toContain('senha');
  });

  it('shows the keys of both files and the pending changes it puts aside, with no values of the file', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, async () => {
      await rig.changes.submit(installB(), ANA);
      await rig.changes.submitMany([sandboxSet('Zombies', 2, 4)], BIA);
    });
    rig.simulator.setScenario('start_fail');
    await rig.repository.addChange(sandboxSet('ZombieMigrate', false, true), BIA.id);

    const preview = await rig.changes.undoPreview();

    expect(preview.available).toBe(true);
    expect(preview.keys).toEqual([
      { file: 'serverIni', key: 'Mods' },
      { file: 'serverIni', key: 'WorkshopItems' },
      { file: 'sandboxVars', key: 'Zombies' },
    ]);
    expect(preview.changes.map((change) => change.intent.type)).toEqual([
      'mod.install',
      'sandbox.set',
    ]);
    expect(preview.pendingCount).toBe(1);
    expect(JSON.stringify(preview)).not.toContain('senha');
  });

  it('finishes when it is done again after a failure between the two files', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, async () => {
      await rig.changes.submit(installB(), ANA);
      await rig.changes.submitMany([sandboxSet('Zombies', 2, 4)], ANA);
    });
    rig.written.length = 0;
    rig.failWrite.name = 'sandboxVars';

    await rig.changes.undo(ANA);
    await rig.advanceUntil(() => rig.executor.currentOperation() === null);

    expect(rig.iniText()).toBe(INI);
    expect(rig.sandboxText()).not.toBe(SANDBOX);
    expect((await rig.repository.listAppliedSets(null)).map((set) => set.kind)).toEqual([
      'normal',
      'normal',
    ]);

    await undoAndWait(rig);

    expect(rig.sandboxText()).toBe(SANDBOX);
    expect(rig.iniText()).toBe(INI);
    expect((await rig.repository.listAppliedSets(null)).map((set) => set.kind)).toEqual(['undo']);
  });

  it('retries a file that changed between the read and the write', async () => {
    const rig = createRig();
    await cycleThenFailure(rig, () => rig.changes.submitMany([sandboxSet('Zombies', 2, 4)], ANA));
    rig.beforeReplaceFile.sandboxVars = () =>
      rig.writeSandbox(rig.sandboxText().replace('ZombieMigrate = true', 'ZombieMigrate = false'));

    await undoAndWait(rig);

    expect(rig.sandboxText()).toBe(
      SANDBOX.replace('ZombieMigrate = true', 'ZombieMigrate = false'),
    );
  });
});
