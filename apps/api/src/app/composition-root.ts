import path from 'node:path';
import { createWriteGuard, type WriteGuard } from '../core/write-guard';
import {
  createAlertAcksRepository,
  createAlertsRoutes,
  createAlertsService,
  createGameUpdateWatcher,
  type AlertsService,
} from '../modules/alerts';
import {
  createChangesHooks,
  createChangesRepository,
  createChangesRoutes,
  createChangesService,
  type ChangesService,
} from '../modules/changes';
import { type ServerFiles } from '../modules/changes/ports';
import {
  createWorldRoutes,
  createWorldService,
  validateChanges,
  type WorldService,
} from '../modules/world';
import {
  createActivity,
  createActivityRoutes,
  createIpRetention,
  createTimeline,
  type ActivityService,
  type ActivityTimeline,
} from '../modules/activity';
import {
  createAccount,
  createAccountRoutes,
  createAuth,
  createAuthRoutes,
  createPasswordConfirmation,
  type PasswordConfirmation,
  createFirstAccess,
  createLogin,
  createSessions,
  type AccountService,
  type FirstAccessService,
  type LoginService,
  type SessionsService,
} from '../modules/auth';
import {
  createAutoShutdownRoutes,
  createAutoShutdownScheduler,
  createAutoShutdownSettings,
  createSettingsRepository,
  type AutoShutdownSettingsService,
} from '../modules/auto-shutdown';
import {
  createBackupLock,
  createBackupRequestService,
  createBackupRoutes,
  createBackupRunsRepository,
  createBackupRunsService,
  createBackupService,
  createHistoryReader,
  createResultReader,
  type BackupRequestService,
  type BackupRunsService,
} from '../modules/backup';
import {
  createModLoadChecks,
  createModLoadRepository,
  createModsRoutes,
  createInstalledVersionReader,
  createModsService,
  type ModsService,
} from '../modules/mods';
import { createEventsRoutes } from '../modules/events/routes';
import { createMetrics, createMetricsRoutes, type Metrics } from '../modules/metrics';
import {
  createIngestFrom,
  createPlayerHistory,
  createPlayerHistoryRetention,
  createPlayerHistoryRoutes,
  createPlayerHistoryTimeline,
  type PlayerHistoryTimeline,
} from '../modules/players-history';
import {
  createExecutor,
  createGameVersionReader,
  GAME_APP_ID,
  createObservationsRepository,
  createOperationsRepository,
  createPlayersRoutes,
  createPlayersService,
  createServerLogRoutes,
  createServerRoutes,
  createStartFailureService,
  createSupervisor,
  type ControllerPort,
  type Executor,
  type OperationPort,
  type PlayersService,
  type StartFailureService,
  type Supervisor,
} from '../modules/server';
import { createControllerAdapter } from '../platform/controller-client';
import { createStatfsDiskUsage } from '../platform/disk';
import { createGameBuilds, createWorkshop } from '../platform/steam';
import { createWorkshopFiles } from '../platform/workshop-files';
import { createUserLogSource } from '../platform/game-logs';
import { type Config } from '../platform/config';
import { createSystemClock, type Clock } from '../platform/clock';
import { createPasswordHasher, createSecretCipher } from '../platform/crypto';
import { createFileBackupTrigger, createSimulatedBackupTrigger } from '../platform/backup-trigger';
import { DATABASE_FILE, openDatabase, type Db } from '../platform/db';
import { EventBus } from '../platform/events';
import { createServerFiles } from '../platform/files';
import { createLogger, type Logger } from '../platform/logger';
import { buildApp, type RoutePlugin } from './http';
import { runSelfCheck } from './self-check';

export interface ModuleDeps {
  config: Config;
  logger: Logger;
  clock: Clock;
  db: Db;
  events: EventBus;
  activity: ActivityService;
  timeline: ActivityTimeline;
  sessions: SessionsService;
  login: LoginService;
  firstAccess: FirstAccessService;
  account: AccountService;
  passwordConfirmation: PasswordConfirmation;
  controller: ControllerPort;
  writeGuard: WriteGuard;
  files: ServerFiles;
  changes: ChangesService;
  alerts: AlertsService;
  backupRuns: BackupRunsService;
  backupRequests: BackupRequestService;
  autoShutdown: AutoShutdownSettingsService;
  mods: ModsService;
  world: WorldService;
  supervisor: Supervisor;
  executor: Executor;
  players: PlayersService;
  playerHistoryTimeline: PlayerHistoryTimeline;
  startFailure: StartFailureService;
  metrics: Metrics;
}

type ModuleFactory = (deps: ModuleDeps) => RoutePlugin;

// Each module adds a factory here; it receives the adapters and returns its routes.
const MODULES: readonly ModuleFactory[] = [
  createAuthRoutes,
  createAccountRoutes,
  createEventsRoutes,
  createServerRoutes,
  ({ controller, sessions }) => createServerLogRoutes({ controller, sessions }),
  createPlayersRoutes,
  ({ playerHistoryTimeline }) => createPlayerHistoryRoutes({ timeline: playerHistoryTimeline }),
  ({ metrics }) => createMetricsRoutes({ history: metrics.history }),
  ({ timeline }) => createActivityRoutes({ timeline }),
  ({ changes, passwordConfirmation }) => createChangesRoutes({ changes, passwordConfirmation }),
  ({ alerts }) => createAlertsRoutes({ alerts }),
  ({ backupRuns, backupRequests }) =>
    createBackupRoutes({ runs: backupRuns, requests: backupRequests }),
  ({ autoShutdown }) => createAutoShutdownRoutes({ autoShutdown }),
  ({ mods }) => createModsRoutes({ mods }),
  ({ world }) => createWorldRoutes({ world }),
];

// The only place that creates adapters and hands them to the modules, by hand and in order.
// Tests skip it and call buildApp with fakes.
export async function createApp(config: Config) {
  const logger = createLogger(config);
  const clock = createSystemClock();
  // Migrated before anything else is built, so a bad database stops the start before a port opens.
  const database = openDatabase(path.join(config.dirs.data, DATABASE_FILE), { clock, logger });
  const events = new EventBus({
    onListenerError: (error) => logger.error({ err: error }, 'event listener failed'),
  });
  const activity = createActivity(database.db, { clock, events, logger });
  const sessions = createSessions(database.db, { clock });
  const hasher = createPasswordHasher();
  const auth = createAuth(database.db, {
    clock,
    activity,
    hasher,
    cipher: createSecretCipher(config.totpKey),
  });
  const timeline = createTimeline(database.db, { users: auth, logger });
  const ipRetention = createIpRetention(database.db, { sessions, clock, logger });
  const playerHistoryRetention = createPlayerHistoryRetention(database.db, { clock, logger });
  const login = createLogin(database.db, { auth, sessions, hasher, clock, activity, logger });
  const firstAccess = createFirstAccess(database.db, { auth, sessions, hasher, clock, activity });
  const account = createAccount(database.db, { auth, sessions, hasher, clock, activity });
  const passwordConfirmation = createPasswordConfirmation(database.db, {
    hasher,
    sessions,
    clock,
    activity,
  });
  const controller = await createControllerAdapter(config, { logger, clock });
  // A failure does not stop the start (the panel must open to show the problem): it only blocks
  // the writes, until the API restarts.
  const writeGuard = createWriteGuard(await runSelfCheck(config, { logger }));
  const files = createServerFiles({
    serverDir: config.dirs.server,
    dataDir: config.dirs.data,
    serverName: config.serverName,
    writeGuard,
    clock,
    logger,
  });
  const backupLock = createBackupLock({
    runDir: config.dirs.run,
    writeGuard,
    clock,
    logger,
    activity,
  });
  const backup = createBackupService({
    reader: createResultReader({ runDir: config.dirs.run, logger }),
    lock: backupLock,
    repository: createBackupRunsRepository(database.db),
    activity,
    clock,
    logger,
  });
  const settingsRepository = createSettingsRepository(database.db);
  const backupRequests = createBackupRequestService({
    trigger:
      controller.kind === 'simulated'
        ? createSimulatedBackupTrigger({ runDir: config.dirs.run, writeGuard, clock, logger })
        : createFileBackupTrigger({ runDir: config.dirs.run, writeGuard, clock, logger }),
    settings: {
      read: (key) => settingsRepository.read(key),
      change: (key, decide) =>
        settingsRepository.change(key, decide, { at: clock.now(), by: null }),
    },
    backup,
    supervisor: { state: () => supervisor.state() },
    executor: { currentOperation: () => executor.currentOperation() },
    writeGuard,
    activity,
    clock,
    logger,
  });
  const backupRuns = createBackupRunsService({
    history: createHistoryReader({ runDir: config.dirs.run, clock, logger }),
    backup,
    requests: backupRequests,
    clock,
  });
  // The supervisor reads the current operation from the executor, which in turn needs the
  // supervisor to publish what it does: the port closes the loop.
  const operationsRepository = createOperationsRepository(database.db);
  const operationPort: OperationPort = { currentOperation: () => executor.currentOperation() };
  const supervisor = createSupervisor({
    controller: controller.port,
    clock,
    events,
    activity,
    observations: createObservationsRepository(database.db),
    operations: operationPort,
    attempts: operationsRepository,
    backup: backupLock,
    writeGuard,
    logger,
    simulated: controller.kind === 'simulated',
    gameVersion: createGameVersionReader({ dir: config.dirs.steamapps, logger }),
  });
  // The changes need the executor to write with the server off, and the executor needs their hooks
  // to apply them: the port closes the loop, as with the supervisor.
  const changes = createChangesService({
    repository: createChangesRepository(database.db, { clock, logger }),
    files,
    users: auth,
    cycle: operationsRepository,
    controller: controller.port,
    supervisor,
    executor: {
      runExclusive: (kind, requester, steps) => executor.runExclusive(kind, requester, steps),
      recover: (requester, restore) => executor.recover(requester, restore),
    },
    activity,
    events,
    logger,
    validateSandbox: validateChanges,
  });
  const executor = createExecutor({
    controller: controller.port,
    supervisor,
    backupLock,
    operations: operationsRepository,
    hooks: createChangesHooks(changes),
    backupRequests,
    activity,
    clock,
    logger,
  });

  const modIni = { read: async () => (await files.readConfigFile('serverIni')).text };
  const modLoadChecks = createModLoadChecks({
    watch: supervisor,
    events,
    ini: modIni,
    changes,
    repository: createModLoadRepository(database.db),
    activity,
    clock,
    logger,
  });
  const mods = createModsService({
    steam: createWorkshop(config),
    clock,
    ini: modIni,
    loadResults: modLoadChecks.results,
    installedVersions: createInstalledVersionReader({ dir: config.dirs.steamapps, logger }),
    backup,
    activity,
    logger,
    workshopFiles: createWorkshopFiles({ dir: config.dirs.workshop, logger }),
    changes: {
      pending: () => changes.list(),
      installsOf: (workshopIds) => changes.installsOf(workshopIds),
      submit: (intent, actor, ip, options) => changes.submit(intent, actor, ip, options),
      serverIsOff: () => supervisor.state().status === 'off',
    },
  });
  const world = createWorldService({
    files,
    changes,
    logger,
    installedMods: {
      workshopIds: async () => (await mods.listInstalled()).items.map((mod) => mod.workshopId),
    },
  });

  const gameUpdate = createGameUpdateWatcher({
    source: createGameBuilds(config),
    appId: GAME_APP_ID,
    installed: () => supervisor.state().game,
    clock,
    logger,
  });

  const alerts = createAlertsService({
    backup,
    changes,
    server: { externalStart: () => supervisor.state().externalStart },
    gameUpdate,
    acks: createAlertAcksRepository(database.db),
    activity,
    events,
    clock,
    logger,
  });

  const autoShutdown = createAutoShutdownSettings({
    repository: settingsRepository,
    events,
    activity,
    clock,
    logger,
  });

  const playerHistoryTimeline = createPlayerHistoryTimeline(database.db, { clock });
  const playerHistory = createPlayerHistory(database.db, {
    ingestFrom: createIngestFrom({ store: createSettingsRepository(database.db), clock }),
    logger,
  });

  const players = createPlayersService({
    source: createUserLogSource({ dir: config.dirs.logs }),
    run: { current: () => supervisor.gameRun() },
    clock,
    events,
    logger,
    presence: playerHistory,
  });

  const autoShutdownScheduler = createAutoShutdownScheduler({
    settings: autoShutdown,
    server: supervisor,
    players,
    executor,
    backupLock,
    backup,
    writeGuard,
    activity,
    events,
    clock,
    logger,
  });

  const metrics = createMetrics(database.db, {
    controller: controller.port,
    disk: createStatfsDiskUsage(config.dirs.steamapps),
    clock,
    events,
    logger,
  });

  const startFailure = createStartFailureService({
    supervisor,
    failures: operationsRepository,
    controller: controller.port,
  });

  const routes = [
    ...controller.routes,
    ...MODULES.map((createRoutes) =>
      createRoutes({
        config,
        logger,
        clock,
        db: database.db,
        events,
        activity,
        timeline,
        sessions,
        login,
        firstAccess,
        account,
        passwordConfirmation,
        controller: controller.port,
        writeGuard,
        files,
        changes,
        alerts,
        backupRuns,
        backupRequests,
        autoShutdown,
        mods,
        world,
        supervisor,
        executor,
        players,
        playerHistoryTimeline,
        startFailure,
        metrics,
      }),
    ),
  ];
  const app = buildApp({
    logger,
    routes,
    protection: {
      sessions,
      publicOrigin: config.publicOrigin,
      onPermissionDenied: ({ userId, method, route, ip }) =>
        activity.record({
          actor: userId,
          action: 'auth.permission_denied',
          details: { method, route },
          ip,
        }),
    },
  });
  // Starts once the migrations ran and the port is ready, and stops before the database closes.
  // What the last run left running is settled before the supervisor reads the current operation.
  app.addHook('onReady', async () => {
    // A write the last run did not finish leaves a temporary file; only when writing is allowed.
    if (writeGuard.status().ok) await files.removeStaleTemporaries();
    await executor.reconcile();
    // After the operations are settled: an application cut off by a restart is closed or reopened.
    await changes.resume();
    await supervisor.start();
    await modLoadChecks.start();
    await backup.start();
    await backupRequests.start();
    await alerts.start();
    await gameUpdate.start();
    await players.start();
    await autoShutdownScheduler.start();
    await metrics.start();
    await ipRetention.start();
    await playerHistoryRetention.start();
  });
  app.addHook('onClose', () => {
    playerHistoryRetention.stop();
    ipRetention.stop();
    metrics.stop();
    modLoadChecks.stop();
    alerts.stop();
    gameUpdate.stop();
    backupRequests.stop();
    backup.stop();
    autoShutdownScheduler.stop();
    players.stop();
    executor.stop();
    supervisor.stop();
    database.close();
  });
  return app;
}
