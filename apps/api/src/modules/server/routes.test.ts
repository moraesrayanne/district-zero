import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ErrorResponse,
  PlayersOnlineDetails,
  PowerOperationResponse,
  type OnlinePlayers,
  type ServerOperation,
} from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { AppError } from '../../core/errors/app-error';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../../platform/clock';
import { ControllerSimulator } from '../../platform/controller-client/simulator/simulator';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createBackupLock } from '../backup';
import { createExecutor, type Executor } from './executor';
import { createOperationsRepository } from './operations-repository';
import { noHooks } from './ports';
import { createObservationsRepository } from './repository';
import { createServerRoutes } from './routes';
import { createSupervisor } from './supervisor';

const CHECKED_AT = '2026-12-05T20:30:00.000Z';
const PLAYER_LIST: OnlinePlayers = {
  certainty: 'known',
  players: [
    { name: 'Jogador1', since: '2026-12-05T20:26:10.000Z' },
    { name: 'Jogador2', since: '2026-12-05T20:27:10.000Z' },
  ],
  emptySince: null,
  checkedAt: CHECKED_AT,
};
const NOBODY: OnlinePlayers = {
  certainty: 'known',
  players: [],
  emptySince: CHECKED_AT,
  checkedAt: CHECKED_AT,
};

const OPERATION: ServerOperation = {
  id: 7,
  kind: 'stop',
  step: 'controller_stop',
  requestedBy: { kind: 'user', id: 1, name: 'ana' },
  startedAt: CHECKED_AT,
};

let fixture: SecurityFixture;
let cookie: string;
const cleanups: (() => void | Promise<void>)[] = [];

beforeEach(async () => {
  fixture = createSecurityFixture();
  cookie = await fixture.signIn(fixture.addUser('ana'));
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  fixture.cleanup();
});

function createRig(players: OnlinePlayers = NOBODY) {
  const run = vi.fn<Executor['run']>((kind) =>
    Promise.resolve({
      operation: { ...OPERATION, kind },
      finished: Promise.resolve({
        operationId: 7,
        kind,
        status: 'succeeded' as const,
        errorCode: null,
      }),
    }),
  );
  const refresh = vi.fn(() => Promise.resolve(players));
  const app = buildApp({
    routes: [
      createServerRoutes({
        supervisor: { state: () => ({}) as never },
        executor: { run },
        players: { refresh },
        startFailure: {
          current: () => Promise.resolve(null),
          fullLog: () => Promise.reject(new Error('not used here')),
        },
      }),
    ],
    protection: fixture.protection,
  });
  cleanups.push(() => app.close());
  const post = (url: string, payload: unknown, headers = fixture.browserHeaders(cookie)) =>
    app.inject({ method: 'POST', url, payload: payload as object, headers });
  return { run, refresh, post, app };
}

describe('POST /api/server/start', () => {
  it('accepts, with the operation, and passes who asked and from where', async () => {
    const rig = createRig();

    const response = await rig.post('/api/server/start', {});

    expect(response.statusCode).toBe(202);
    expect(PowerOperationResponse.parse(response.json()).operation).toMatchObject({
      kind: 'start',
    });
    const [calledKind, requester] = rig.run.mock.calls[0] ?? [];
    expect(calledKind).toBe('start');
    expect(requester?.author).toEqual({ kind: 'user', id: 1, name: 'ana' });
    expect(requester?.ip).toEqual(expect.any(String));
    expect(rig.refresh).not.toHaveBeenCalled();
  });

  it.each([
    ['SERVER_BUSY', 409, { operation: OPERATION }],
    ['BACKUP_RUNNING', 409, { since: CHECKED_AT }],
    ['INVALID_SERVER_STATE', 409, { status: 'on' }],
    ['CONTROLLER_UNAVAILABLE', 503, undefined],
    ['WRITES_BLOCKED', 423, undefined],
  ] as const)('passes on the refusal of the executor: %s', async (code, status, details) => {
    const rig = createRig();
    rig.run.mockRejectedValueOnce(new AppError(code, code, { details }));

    const response = await rig.post('/api/server/start', {});

    expect(response.statusCode).toBe(status);
    expect(ErrorResponse.parse(response.json())).toMatchObject({ code });
  });
});

describe.each(['stop', 'restart'] as const)('POST /api/server/%s', (kind) => {
  const url = `/api/server/${kind}`;

  it('asks for confirmation, with the list, when someone is playing, and does nothing', async () => {
    const rig = createRig(PLAYER_LIST);

    const response = await rig.post(url, { confirmPlayersOnline: false });

    expect(response.statusCode).toBe(409);
    const body = ErrorResponse.parse(response.json());
    expect(body.code).toBe('PLAYERS_ONLINE');
    const details = PlayersOnlineDetails.parse(body.details);
    expect(
      details.players.certainty === 'known' && details.players.players.map((p) => p.name),
    ).toEqual(['Jogador1', 'Jogador2']);
    expect(rig.run).not.toHaveBeenCalled();
  });

  it('asks for confirmation too when the list cannot be known, with the reason', async () => {
    const rig = createRig({
      certainty: 'unknown',
      reason: 'LOG_UNREADABLE',
      checkedAt: CHECKED_AT,
    });

    const response = await rig.post(url, { confirmPlayersOnline: false });

    expect(response.statusCode).toBe(409);
    expect(
      PlayersOnlineDetails.parse(ErrorResponse.parse(response.json()).details).players,
    ).toMatchObject({
      certainty: 'unknown',
      reason: 'LOG_UNREADABLE',
    });
    expect(rig.run).not.toHaveBeenCalled();
  });

  it('goes on when the person confirmed, without reading the players', async () => {
    const rig = createRig(PLAYER_LIST);

    const response = await rig.post(url, { confirmPlayersOnline: true });

    expect(response.statusCode).toBe(202);
    expect(rig.run.mock.calls[0]?.[0]).toBe(kind);
  });

  it('goes on with nobody there, whatever the field says', async () => {
    const rig = createRig(NOBODY);

    expect((await rig.post(url, { confirmPlayersOnline: false })).statusCode).toBe(202);
    expect((await rig.post(url, { confirmPlayersOnline: true })).statusCode).toBe(202);
  });

  it('leaves the case without contact to the executor, which knows the better reason', async () => {
    const rig = createRig({
      certainty: 'unknown',
      reason: 'SERVER_STATE_UNKNOWN',
      checkedAt: CHECKED_AT,
    });
    rig.run.mockRejectedValueOnce(new AppError('CONTROLLER_UNAVAILABLE'));

    const response = await rig.post(url, { confirmPlayersOnline: false });

    expect(response.statusCode).toBe(503);
  });

  it('passes on a busy server and a running backup', async () => {
    const rig = createRig();
    rig.run.mockRejectedValueOnce(
      new AppError('SERVER_BUSY', 'busy', { details: { operation: OPERATION } }),
    );
    rig.run.mockRejectedValueOnce(new AppError('BACKUP_RUNNING'));

    expect((await rig.post(url, { confirmPlayersOnline: true })).json()).toMatchObject({
      code: 'SERVER_BUSY',
    });
    expect((await rig.post(url, { confirmPlayersOnline: true })).json()).toMatchObject({
      code: 'BACKUP_RUNNING',
    });
  });

  it('refuses a body without the field, or with a field that is not a boolean', async () => {
    const rig = createRig();

    for (const payload of [
      {},
      { confirmPlayersOnline: 'yes' },
      { confirmPlayersOnline: true, extra: 1 },
    ]) {
      const response = await rig.post(url, payload);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(rig.run).not.toHaveBeenCalled();
  });
});

describe('who may use the three routes', () => {
  it.each(['start', 'stop', 'restart'])('answers 401 to /%s without a session', async (action) => {
    const rig = createRig();

    const response = await rig.post(
      `/api/server/${action}`,
      { confirmPlayersOnline: true },
      fixture.browserHeaders(),
    );

    expect(response.statusCode).toBe(401);
    expect(rig.run).not.toHaveBeenCalled();
  });

  it.each(['/api/server/start-failure', '/api/server/start-failure/log'])(
    'answers 401 to GET %s without a session',
    async (url) => {
      const rig = createRig();

      const response = await rig.app.inject({ method: 'GET', url });

      expect(response.statusCode).toBe(401);
    },
  );

  it('refuses a request without the header of the panel', async () => {
    const rig = createRig();

    const response = await rig.post('/api/server/start', {}, { cookie });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'CSRF_REJECTED' });
  });

  it('asks for no password', async () => {
    const rig = createRig();

    const response = await rig.post('/api/server/stop', { confirmPlayersOnline: true });

    expect(response.statusCode).toBe(202);
  });
});

describe('with the real executor and the simulator', () => {
  const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

  async function flush() {
    for (let round = 0; round < 12; round += 1) await yieldToEventLoop();
  }

  it('starts the server: 202, then starting and on arrive on the event stream', async () => {
    const clock = createFakeClock(new Date('2026-12-08T12:00:00.000Z'));
    const simulator = new ControllerSimulator({
      clock,
      scenario: 'normal',
      sleep: yieldToEventLoop,
    });
    const events = new EventBus();
    const states: string[] = [];
    events.subscribe((event: DzEvent) => {
      if (event.type === 'server.state') states.push(event.data.status);
    });
    const runDir = mkdtempSync(path.join(tmpdir(), 'dz-power-'));
    cleanups.push(() => rmSync(runDir, { recursive: true, force: true }));
    const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
    const activity = { record: () => Promise.resolve() };
    const writeGuard = createWriteGuard({ ok: true });
    const backupLock = createBackupLock({
      runDir,
      writeGuard,
      clock,
      logger: captured.logger,
      activity,
      repeat: () => () => undefined,
    });
    const supervisor = createSupervisor({
      controller: simulator,
      clock,
      events,
      activity,
      observations: createObservationsRepository(fixture.database.db),
      operations: { currentOperation: () => executor.currentOperation() },
      backup: backupLock,
      writeGuard,
      logger: captured.logger,
      simulated: true,
      repeat: () => () => undefined,
    });
    const executor = createExecutor({
      controller: simulator,
      supervisor,
      backupLock,
      operations: createOperationsRepository(fixture.database.db),
      hooks: noHooks,
      activity,
      clock,
      logger: captured.logger,
      sleep: yieldToEventLoop,
    });
    cleanups.push(() => {
      executor.stop();
      supervisor.stop();
      simulator.reset();
    });
    const app = buildApp({
      routes: [
        createServerRoutes({
          supervisor,
          executor,
          players: { refresh: () => Promise.resolve(NOBODY) },
          startFailure: {
            current: () => Promise.resolve(null),
            fullLog: () => Promise.reject(new Error('not used here')),
          },
        }),
      ],
      protection: fixture.protection,
    });
    cleanups.push(() => app.close());
    await supervisor.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/server/start',
      payload: {},
      headers: fixture.browserHeaders(cookie),
    });

    expect(response.statusCode).toBe(202);
    expect(PowerOperationResponse.parse(response.json()).operation).toMatchObject({
      kind: 'start',
      requestedBy: { kind: 'user', name: 'ana' },
    });
    for (let index = 0; index < 100 && supervisor.state().status !== 'on'; index += 1) {
      clock.advance(2_000);
      await supervisor.tick();
      await flush();
    }
    expect(supervisor.state().status).toBe('on');
    expect(states).toContain('starting');
    expect(states.at(-1)).toBe('on');
    expect(states.indexOf('starting')).toBeLessThan(states.lastIndexOf('on'));
  });
});
