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
import {
  ActivityPage,
  AutoShutdownResponse,
  type AutoShutdownState,
  type Author,
  type ChangeIntent,
} from '@dz/shared';
import { expect } from 'vitest';
import { buildApp } from '../../src/app/http';
import { createSecurityFixture } from '../../src/app/test-support';
import { createWriteGuard } from '../../src/core/write-guard';
import { createFakePasswordConfirmation } from '../../src/modules/auth';
import { createActivity, createActivityRoutes, createTimeline } from '../../src/modules/activity';
import {
  createAutoShutdownRoutes,
  createAutoShutdownScheduler,
  createAutoShutdownSettings,
  createSettingsRepository,
  type AutoShutdownScheduler,
  type AutoShutdownSettingsService,
} from '../../src/modules/auto-shutdown';
import {
  createBackupLock,
  createBackupRunsRepository,
  createBackupService,
  createResultReader,
} from '../../src/modules/backup';
import {
  createChangesHooks,
  createChangesRepository,
  createChangesRoutes,
  createChangesService,
  type ChangesService,
} from '../../src/modules/changes';
import { type ServerFiles } from '../../src/modules/changes/ports';
import { createWorldRoutes, createWorldService, validateChanges } from '../../src/modules/world';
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
  createPlayersService,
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
  // The instant of the fake clock before anything is built (the sessions are made at it).
  startAt?: Date;
  // Adds the automatic shutdown, the real Activity and a players list the test controls.
  autoShutdown?: boolean;
}

// The *_user.txt of the game as the test writes it: only new lines are handed over on each read.
function createFakeUserLog(now: () => Date) {
  const lines: string[] = [];
  let offset = 0;
  const control = { unreadable: false };
  const stamp = () => {
    const at = now();
    const two = (value: number) => String(value).padStart(2, '0');
    const date = `${two(at.getUTCDate())}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCFullYear() % 100)}`;
    const time = `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}:${two(at.getUTCSeconds())}.000`;
    return `[${date} ${time}]`;
  };
  const key = (name: string) =>
    `7656119000000${[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0)}`;
  return {
    control,
    join: (name: string) =>
      lines.push(`${stamp()} ${key(name)} "${name}" fully connected (1,2,0).`),
    leave: (name: string) =>
      lines.push(`${stamp()} ${key(name)} "${name}" disconnected player (1,2,0).`),
    source: {
      read() {
        if (control.unreadable) return Promise.resolve({ kind: 'unreadable' as const });
        const text = lines
          .slice(offset)
          .map((line) => `${line}\n`)
          .join('');
        offset = lines.length;
        return Promise.resolve({ kind: 'read' as const, restarted: false, text, more: false });
      },
      forget() {
        offset = 0;
      },
    },
  };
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
  if (options.startAt) clock.set(options.startAt);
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
  const sandboxPath = path.join(serverDir, 'district_SandboxVars.lua');
  cpSync(FIXTURE_SANDBOX_VARS, sandboxPath);
  const originalIni = readFileSync(iniPath);
  // A copy of the synthetic Workshop folder: a test may add the item that the simulator loads.
  const workshopDir = path.join(root, 'workshop');
  cpSync(WORKSHOP_FIXTURES, workshopDir, { recursive: true });
  const copiesDir = path.join(dataDir, 'file-copies', 'serverIni');
  const sandboxCopiesDir = path.join(dataDir, 'file-copies', 'sandboxVars');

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
  // With the automatic shutdown the records also go to the real Activity, read back by HTTP.
  const realActivity = options.autoShutdown
    ? createActivity(database.db, { clock, events, logger: captured.logger })
    : null;
  const activity = {
    record: (input: { actor: unknown; action: string; details?: Record<string, unknown> }) => {
      recorded.push(input);
      return realActivity ? realActivity.record(input as never) : Promise.resolve();
    },
  };
  const writeGuard = createWriteGuard({ ok: true });
  const calls: string[] = [];
  const writes: { running: boolean }[] = [];

  // The controller that does not answer (the supervisor sees "Sem comunicação" after a few polls).
  const unreachable = { value: false };
  const controller = {
    getState: () =>
      unreachable.value
        ? Promise.reject(new Error('controller unreachable'))
        : simulator.getState(),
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

  // The automatic shutdown, built the way the composition root does, over the same pieces. The
  // timers are replaced by calls the test makes.
  const noRepeat = () => () => undefined;
  const userLog = createFakeUserLog(() => clock.now());
  const playersService = createPlayersService({
    source: userLog.source,
    run: { current: () => supervisor.gameRun() },
    clock,
    events,
    logger: captured.logger,
    repeat: noRepeat,
  });
  const backupService = createBackupService({
    reader: createResultReader({ runDir, logger: captured.logger }),
    lock: backupLock,
    repository: createBackupRunsRepository(database.db),
    activity,
    clock,
    logger: captured.logger,
    repeat: noRepeat,
  });
  const autoShutdownState: {
    settings: AutoShutdownSettingsService;
    scheduler: AutoShutdownScheduler;
  } | null = options.autoShutdown ? buildAutoShutdown() : null;
  function buildAutoShutdown() {
    const settings = createAutoShutdownSettings({
      repository: createSettingsRepository(database.db),
      events,
      activity,
      clock,
      logger: captured.logger,
    });
    const scheduler = createAutoShutdownScheduler({
      settings,
      server: supervisor,
      players: playersService,
      executor,
      backupLock,
      backup: backupService,
      writeGuard,
      activity,
      events,
      clock,
      logger: captured.logger,
      repeat: noRepeat,
    });
    return { settings, scheduler };
  }
  const timeline = createTimeline(database.db, {
    users: {
      usernamesOf: (ids) => Promise.resolve(new Map(ids.map((id) => [id, names.get(id) ?? '']))),
    },
    logger: captured.logger,
  });
  const app = buildApp({
    routes: [
      ...(autoShutdownState
        ? [
            createActivityRoutes({ timeline }),
            createAutoShutdownRoutes({
              // Looked up on each call: the test replaces the service to restart the API.
              autoShutdown: {
                state: () => autoShutdownState.settings.state(),
                update: (actor, patch, ip) => autoShutdownState.settings.update(actor, patch, ip),
              },
            }),
          ]
        : []),
      createServerRoutes({
        supervisor,
        executor,
        players: autoShutdownState
          ? playersService
          : ({
              refresh: () =>
                Promise.resolve({
                  certainty: 'known',
                  players: [],
                  at: clock.now().toISOString(),
                }),
            } as never),
        startFailure: createStartFailureService({
          supervisor,
          failures: operationsRepository,
          controller: { ...controller, logs: simulator.logs.bind(simulator) },
        }),
      }),
      createChangesRoutes({ changes, passwordConfirmation }),
      createModsRoutes({ mods, passwordConfirmation }),
      createWorldRoutes({ world: createWorldService({ files, changes }) }),
    ],
    protection: fixture.protection,
  });

  cleanups.push(() => {
    void app.close();
    autoShutdownState?.scheduler.stop();
    playersService.stop();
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
    app,
    fixture,
    cookies,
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
    sandboxText: () => readFileSync(sandboxPath, 'utf8'),
    writeSandbox: (text: string) => writeFileSync(sandboxPath, text),
    // The backup script takes its lock with a mkdir in run/ (docs/runbook/backup-lock.md).
    takeBackupLock: () => mkdirSync(path.join(runDir, 'backup.lock')),
    // The folder of the server before and after: only the ini may differ.
    photograph: () => photograph(serverDir),
    copies: () => (existsSync(copiesDir) ? readdirSync(copiesDir).length : 0),
    sandboxCopies: () => (existsSync(sandboxCopiesDir) ? readdirSync(sandboxCopiesDir).length : 0),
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

  const auto = autoShutdownState && createAutoShutdownControls();
  function createAutoShutdownControls() {
    const built = autoShutdownState;
    if (!built) throw new Error('the automatic shutdown is not part of this rig');
    const state = built;
    // What the stream would carry: the `autoshutdown` events, as published on the bus.
    const published: AutoShutdownState[] = [];
    events.subscribe((event) => {
      if (event.type === 'autoshutdown') published.push(event.data);
    });
    const lockDir = path.join(runDir, 'backup.lock');

    // One step of the clock. The list of players is read right after the clock moves, as its
    // 5 s timer would (a list left behind would be "stale" to the round the supervisor wakes),
    // then the supervisor polls and the scheduler runs.
    async function step(milliseconds: number) {
      clock.advance(milliseconds);
      await playersService.refresh();
      await rig.advance(0);
      await state.scheduler.refresh();
      await flush();
    }
    async function stepUntil(condition: () => boolean, milliseconds = 60_000, limit = 40) {
      for (let index = 0; index < limit && !condition(); index += 1) await step(milliseconds);
      expect(condition()).toBe(true);
    }
    // The cookies were made at the start; a jump of the clock may have expired them.
    async function signInAgain() {
      cookies.ana = await fixture.signIn(userIds.ana);
      cookies.bea = await fixture.signIn(userIds.bea);
    }
    async function status() {
      const response = await api.get('/api/auto-shutdown');
      expect(response.statusCode).toBe(200);
      return AutoShutdownResponse.parse(response.json());
    }
    async function put(body: Record<string, unknown>, who: Who = 'ana') {
      const response = await app.inject({
        method: 'PUT',
        url: '/api/auto-shutdown',
        headers: fixture.browserHeaders(cookies[who]),
        payload: body,
      });
      return response;
    }
    async function timelineItems() {
      const response = await api.get('/api/activity?limit=100');
      expect(response.statusCode).toBe(200);
      return ActivityPage.parse(response.json()).items;
    }

    return {
      step,
      stepUntil,
      status,
      put,
      timelineItems,
      signInAgain,
      published,
      players: {
        join: userLog.join,
        leave: userLog.leave,
        unreadable: (value: boolean) => {
          userLog.control.unreadable = value;
        },
        refresh: () => playersService.refresh(),
      },
      // The backup script takes its lock with a mkdir in run/ (docs/runbook/backup-lock.md).
      backupScript: {
        takeLock: () => mkdirSync(lockDir),
        releaseLock: () => rmSync(lockDir, { recursive: true, force: true }),
      },
      controllerAnswers: (answers: boolean) => {
        unreachable.value = !answers;
      },
      async start() {
        await playersService.refresh();
        await state.scheduler.start();
        await flush();
      },
      // The API restarts: the settings stay in the database, the memory of the countdown does not.
      async restartApi() {
        state.scheduler.stop();
        const next = buildAutoShutdown();
        state.settings = next.settings;
        state.scheduler = next.scheduler;
        await next.scheduler.start();
        await flush();
      },
    };
  }

  return { ...rig, auto };
}

export type Rig = Awaited<ReturnType<typeof createRig>>;

// A rig that has the automatic shutdown: the controls are never missing.
export async function createAutoShutdownRig(options: Omit<RigOptions, 'autoShutdown'> = {}) {
  const rig = await createRig({ ...options, autoShutdown: true });
  if (!rig.auto) throw new Error('the automatic shutdown was not built');
  return { ...rig, auto: rig.auto };
}
export type AutoShutdownRig = Awaited<ReturnType<typeof createAutoShutdownRig>>;
