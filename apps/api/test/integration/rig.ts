import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Author, type ChangeIntent } from '@dz/shared';
import { expect } from 'vitest';
import { buildApp } from '../../src/app/http';
import { createSecurityFixture } from '../../src/app/test-support';
import { createWriteGuard } from '../../src/core/write-guard';
import { createFakePasswordConfirmation } from '../../src/modules/auth';
import { createBackupLock } from '../../src/modules/backup';
import {
  createChangesHooks,
  createChangesRepository,
  createChangesRoutes,
  createChangesService,
  type ChangesService,
} from '../../src/modules/changes';
import { type ServerFiles } from '../../src/modules/changes/ports';
import {
  createModLoadChecks,
  createModLoadRepository,
  createModsRoutes,
  createModsService,
} from '../../src/modules/mods';
import {
  createExecutor,
  createObservationsRepository,
  createOperationsRepository,
  createServerRoutes,
  createStartFailureService,
  createSupervisor,
  type Executor,
} from '../../src/modules/server';
import { ControllerSimulator } from '../../src/platform/controller-client/simulator/simulator';
import { type SimulatorScenario } from '../../src/platform/config';
import { EventBus } from '../../src/platform/events';
import { createServerFiles } from '../../src/platform/files';
import { createCapturedLogger } from '../../src/platform/logger/capture';
import { createRecordedWorkshop } from '../../src/platform/steam/recorded';
import { createWorkshopFiles } from '../../src/platform/workshop-files';
import { WORKSHOP_FIXTURES } from '../workshop';

// The reduced sample of the real district.ini (Build 42.22.2): comments, many keys and long lines.
const FIXTURE_INI = new URL('../fixtures/ini/district.ini', import.meta.url);
const FIXTURE_SANDBOX_VARS = new URL('../fixtures/lua/sandbox-vars.lua', import.meta.url);
export const PASSWORD = 'senha-certa-falsa';

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));
async function flush() {
  for (let round = 0; round < 12; round += 1) await yieldToEventLoop();
}

export const install = (workshopId: string, modIds: string[]): ChangeIntent => ({
  type: 'mod.install',
  workshopId,
  title: `Example ${workshopId}`,
  modIds,
  maps: [],
  requires: [],
});

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

// What the folder of the server holds: name and hash of every file, so that "the world is intact"
// is a comparison of two photos.
function photograph(dir: string, prefix = ''): Record<string, string> {
  const photo: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory())
      Object.assign(photo, photograph(path.join(dir, entry.name), `${name}/`));
    else photo[name] = sha(readFileSync(path.join(dir, entry.name)));
  }
  return photo;
}

// The keys of the lines that are in one text and not in the other, as a multiset of whole lines:
// the order of the lines does not matter, a line that moved is not a changed line.
export function changedKeys(before: string, after: string): string[] {
  const count = new Map<string, number>();
  for (const line of before.split('\n')) count.set(line, (count.get(line) ?? 0) + 1);
  const keys = new Set<string>();
  for (const line of after.split('\n')) {
    const left = count.get(line) ?? 0;
    if (left > 0) count.set(line, left - 1);
    else keys.add(line.split('=')[0] ?? line);
  }
  for (const [line, left] of count) if (left > 0) keys.add(line.split('=')[0] ?? line);
  return [...keys].sort();
}

export interface RigOptions {
  scenario?: SimulatorScenario;
}

const rigs: { writes: { running: boolean }[] }[] = [];
const cleanups: (() => void)[] = [];

// The witness of every test: no write of the files may have happened with the container running.
export function finishRigs() {
  try {
    for (const rig of rigs) expect(rig.writes.filter((write) => write.running)).toEqual([]);
  } finally {
    rigs.length = 0;
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  }
}

export async function createRig(options: RigOptions = {}) {
  const fixture = createSecurityFixture();
  const clock = fixture.clock;
  const database = fixture.database;
  const userIds = { ana: fixture.addUser('ana'), bea: fixture.addUser('bea') };
  const cookies = {
    ana: await fixture.signIn(userIds.ana),
    bea: await fixture.signIn(userIds.bea),
  };
  const authors = {
    ana: { kind: 'user', id: userIds.ana, name: 'ana' },
    bea: { kind: 'user', id: userIds.bea, name: 'bea' },
  } satisfies Record<string, Author>;
  const names = new Map([
    [userIds.ana, 'ana'],
    [userIds.bea, 'bea'],
  ]);

  const root = mkdtempSync(path.join(tmpdir(), 'dz-integration-'));
  const serverDir = path.join(root, 'Server');
  const dataDir = path.join(root, 'data');
  const runDir = path.join(root, 'run');
  for (const dir of [serverDir, dataDir, runDir]) mkdirSync(dir);
  const iniPath = path.join(serverDir, 'district.ini');
  cpSync(FIXTURE_INI, iniPath);
  cpSync(FIXTURE_SANDBOX_VARS, path.join(serverDir, 'district_SandboxVars.lua'));
  const originalIni = readFileSync(iniPath);
  // A copy of the synthetic Workshop folder: a test may add the item that the simulator loads.
  const workshopDir = path.join(root, 'workshop');
  cpSync(WORKSHOP_FIXTURES, workshopDir, { recursive: true });
  const copiesDir = path.join(dataDir, 'file-copies', 'serverIni');

  const rewrite: { transform?: (text: string) => string } = {};
  const simulator = new ControllerSimulator({
    clock,
    scenario: options.scenario ?? 'normal',
    sleep: yieldToEventLoop,
    // What the real game does while it shuts down: it rewrites its own settings file.
    onStopped: () => {
      if (rewrite.transform) {
        writeFileSync(iniPath, rewrite.transform(readFileSync(iniPath, 'utf8')));
      }
    },
  });
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const events = new EventBus();
  const recorded: { actor: unknown; action: string; details?: Record<string, unknown> }[] = [];
  const activity = {
    record: (input: { actor: unknown; action: string; details?: Record<string, unknown> }) => {
      recorded.push(input);
      return Promise.resolve();
    },
  };
  const writeGuard = createWriteGuard({ ok: true });
  const calls: string[] = [];
  const writes: { running: boolean }[] = [];

  const controller = {
    getState: () => simulator.getState(),
    start: () => {
      calls.push('controller.start');
      return simulator.start();
    },
    stop: () => {
      calls.push('controller.stop');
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
  const files: ServerFiles = {
    readConfigFile: (name) => realFiles.readConfigFile(name),
    snapshot: (name, reason) => realFiles.snapshot(name, reason),
    // The witness: each write is noted with the state of the container at that very moment.
    replaceConfigFile: async (name, change) => {
      writes.push({ running: (await simulator.getState()).running });
      return realFiles.replaceConfigFile(name, change);
    },
  };

  const operationsRepository = createOperationsRepository(database.db);
  const backupLock = createBackupLock({
    runDir,
    writeGuard,
    clock,
    logger: captured.logger,
    activity,
    repeat: () => () => undefined,
  });
  const supervisor = createSupervisor({
    controller: { ...controller, logs: simulator.logs.bind(simulator) },
    clock,
    events,
    activity,
    observations: createObservationsRepository(database.db),
    operations: { currentOperation: () => executor.currentOperation() },
    attempts: operationsRepository,
    backup: { status: () => backupLock.status() },
    writeGuard,
    logger: captured.logger,
    simulated: true,
    repeat: () => () => undefined,
  });
  const repository = createChangesRepository(database.db, { clock, logger: captured.logger });
  const changes: ChangesService = createChangesService({
    repository,
    files,
    users: {
      usernamesOf: (ids) => Promise.resolve(new Map(ids.map((id) => [id, names.get(id) ?? '']))),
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
  // The Steam answers from the recorded files and the Workshop folder is the synthetic one.
  // The last backup, as the tests of the removal set it (the real service reads run/).
  const backupResult = {
    recent: true,
    lastSuccessAt: new Date('2026-01-01T06:00:00Z') as Date | null,
    hasRecentBackup() {
      return Promise.resolve({
        recent: backupResult.recent,
        lastSuccessAt: backupResult.lastSuccessAt,
      });
    },
  };
  const modIni = { read: async () => (await files.readConfigFile('serverIni')).text };
  const modLoadChecks = createModLoadChecks({
    watch: supervisor,
    events,
    ini: modIni,
    changes,
    repository: createModLoadRepository(database.db),
    activity: {
      record: (input) => activity.record(input),
    },
    clock,
    logger: captured.logger,
  });
  const mods = createModsService({
    steam: createRecordedWorkshop(),
    clock,
    ini: modIni,
    loadResults: modLoadChecks.results,
    backup: backupResult,
    activity: { record: (input) => activity.record(input) },
    logger: captured.logger,
    workshopFiles: createWorkshopFiles({ dir: workshopDir, logger: captured.logger }),
    changes: {
      pending: () => changes.list(),
      installsOf: (workshopIds) => changes.installsOf(workshopIds),
      submit: (intent, actor, ip, options) => changes.submit(intent, actor, ip, options),
      serverIsOff: () => supervisor.state().status === 'off',
    },
  });
  const passwordConfirmation = createFakePasswordConfirmation(PASSWORD);
  const app = buildApp({
    routes: [
      createServerRoutes({
        supervisor,
        executor,
        players: {
          refresh: () =>
            Promise.resolve({ certainty: 'known', players: [], at: clock.now().toISOString() }),
        } as never,
        startFailure: createStartFailureService({
          supervisor,
          failures: operationsRepository,
          controller: { ...controller, logs: simulator.logs.bind(simulator) },
        }),
      }),
      createChangesRoutes({ changes, passwordConfirmation }),
      createModsRoutes({ mods, passwordConfirmation }),
    ],
    protection: fixture.protection,
  });

  cleanups.push(() => {
    void app.close();
    modLoadChecks.stop();
    executor.stop();
    supervisor.stop();
    simulator.reset();
    fixture.cleanup();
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

  type Who = keyof typeof cookies;
  type Body = Record<string, unknown>;
  const api = {
    get: (url: string, who: Who = 'ana') =>
      app.inject({ method: 'GET', url, headers: { cookie: cookies[who] } }),
    post: (url: string, body: Body, who: Who = 'ana') =>
      app.inject({
        method: 'POST',
        url,
        headers: fixture.browserHeaders(cookies[who]),
        payload: body,
      }),
    delete: (url: string, who: Who = 'ana') =>
      app.inject({ method: 'DELETE', url, headers: fixture.browserHeaders(cookies[who]) }),
  };

  const rig = {
    api,
    authors,
    changes,
    repository,
    simulator,
    supervisor,
    executor,
    calls,
    writes,
    recorded,
    events,
    workshopDir,
    modLoadChecks,
    backupResult,
    clock,
    advance,
    advanceUntil,
    originalIni,
    iniBytes: () => readFileSync(iniPath),
    iniText: () => readFileSync(iniPath, 'utf8'),
    writeIni: (text: string) => writeFileSync(iniPath, text),
    // The folder of the server before and after: only the ini may differ.
    photograph: () => photograph(serverDir),
    copies: () => (existsSync(copiesDir) ? readdirSync(copiesDir).length : 0),
    rewriteIniOnStop: (transform: (text: string) => string) => {
      rewrite.transform = transform;
    },
    async waitForIdle() {
      await advanceUntil(() => executor.currentOperation() === null);
    },
    async bootToOn() {
      await supervisor.start();
      await modLoadChecks.start();
      await simulator.start();
      await advanceUntil(() => supervisor.state().status === 'on');
      await advance(2_000);
      calls.length = 0;
    },
    async boot() {
      await supervisor.start();
      await modLoadChecks.start();
      await advance(2_000);
    },
    async power(action: 'start' | 'stop' | 'restart', who: Who = 'ana') {
      const body = action === 'start' ? {} : { confirmPlayersOnline: true };
      const response = await api.post(`/api/server/${action}`, body, who);
      expect(response.statusCode).toBe(202);
      await rig.waitForIdle();
    },
  };
  rigs.push(rig);
  return rig;
}

export type Rig = Awaited<ReturnType<typeof createRig>>;
