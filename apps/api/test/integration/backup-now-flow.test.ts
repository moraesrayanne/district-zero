import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ActivityPage, BackupRequestResponse, BackupsResponse, ErrorResponse } from '@dz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app/http';
import { createSecurityFixture } from '../../src/app/test-support';
import { createWriteGuard } from '../../src/core/write-guard';
import { createActivity, createActivityRoutes, createTimeline } from '../../src/modules/activity';
import { createSettingsRepository } from '../../src/modules/auto-shutdown';
import {
  createBackupLock,
  createBackupRequestService,
  createBackupRoutes,
  createBackupRunsRepository,
  createBackupRunsService,
  createBackupService,
  createHistoryReader,
  createResultReader,
} from '../../src/modules/backup';
import { createSimulatedBackupTrigger } from '../../src/platform/backup-trigger';
import { EventBus } from '../../src/platform/events';
import { createCapturedLogger } from '../../src/platform/logger/capture';

// The path of "Criar backup agora" through the routes: the real services, a real database and run
// folder, the simulated trigger (the one of the simulated environment) and a fake clock. The
// server and the executor are stubs: their rules have tests of their own (ADR-0013: no browser).
const START = new Date('2026-12-10T15:00:00.000Z');
const MINUTE = 60_000;
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function createRig() {
  const fixture = createSecurityFixture();
  const { clock } = fixture;
  clock.set(START);
  const ana = fixture.addUser('ana');
  const bea = fixture.addUser('bea');
  const cookies = { ana: await fixture.signIn(ana), bea: await fixture.signIn(bea) };
  const names = new Map([
    [ana, 'ana'],
    [bea, 'bea'],
  ]);
  const runDir = mkdtempSync(path.join(tmpdir(), 'dz-backup-now-'));
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const events = new EventBus();
  const activity = createActivity(fixture.database.db, {
    clock,
    events,
    logger: captured.logger,
  });
  const writeGuard = createWriteGuard({ ok: true });
  const state = { server: 'off', operation: null as unknown };
  // The end of the simulated backup is driven by hand, as the real one ends on its own time.
  const finishing: (() => Promise<void>)[] = [];

  const backup = createBackupService({
    reader: createResultReader({ runDir, logger: captured.logger }),
    lock: createBackupLock({
      runDir,
      writeGuard,
      clock,
      logger: captured.logger,
      activity,
      repeat: () => () => undefined,
    }),
    repository: createBackupRunsRepository(fixture.database.db),
    activity,
    clock,
    logger: captured.logger,
    repeat: () => () => undefined,
  });
  const settings = createSettingsRepository(fixture.database.db);
  const requests = createBackupRequestService({
    trigger: createSimulatedBackupTrigger({
      runDir,
      writeGuard,
      clock,
      logger: captured.logger,
      schedule: (task) => {
        finishing.push(task);
      },
    }),
    settings: {
      read: (key) => settings.read(key),
      change: (key, decide) => settings.change(key, decide, { at: clock.now(), by: null }),
    },
    backup,
    supervisor: { state: () => ({ status: state.server }) },
    executor: { currentOperation: () => state.operation },
    writeGuard,
    activity,
    clock,
    logger: captured.logger,
    repeat: () => () => undefined,
  });
  const runs = createBackupRunsService({
    history: createHistoryReader({ runDir, clock, logger: captured.logger }),
    backup,
    requests,
    clock,
  });
  const timeline = createTimeline(fixture.database.db, {
    users: {
      usernamesOf: (ids) => Promise.resolve(new Map(ids.map((id) => [id, names.get(id) ?? '']))),
    },
    logger: captured.logger,
  });
  const app = buildApp({
    routes: [createBackupRoutes({ runs, requests }), createActivityRoutes({ timeline })],
    protection: fixture.protection,
  });
  await app.ready();
  cleanups.push(async () => {
    await app.close();
    fixture.cleanup();
    rmSync(runDir, { recursive: true, force: true });
  });

  const as = (who: 'ana' | 'bea') => fixture.browserHeaders(cookies[who]);
  return {
    clock,
    state,
    runDir,
    ana,
    bea,
    request: (who: 'ana' | 'bea' = 'ana') =>
      app.inject({ method: 'POST', url: '/api/backups', payload: {}, headers: as(who) }),
    requestWithoutSession: () =>
      app.inject({
        method: 'POST',
        url: '/api/backups',
        payload: {},
        headers: fixture.browserHeaders(),
      }),
    list: async () =>
      BackupsResponse.parse(
        (await app.inject({ method: 'GET', url: '/api/backups', headers: as('ana') })).json(),
      ),
    // What the cycle of the backup and the one of the request do every 30 seconds.
    tick: async () => {
      await backup.refresh();
      await requests.refresh();
    },
    finish: async () => {
      for (const task of finishing.splice(0)) await task();
    },
    activity: async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/activity',
        headers: as('ana'),
      });
      return ActivityPage.parse(response.json())
        .items.filter((item) => item.action.startsWith('backup.'))
        .reverse();
    },
    // The script failing: it writes the result file itself.
    scriptFails: (startedAt: Date) =>
      writeFileSync(
        path.join(runDir, 'backup-result.json'),
        JSON.stringify({
          version: 1,
          status: 'failure',
          startedAt: startedAt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          finishedAt: new Date(startedAt.getTime() + MINUTE)
            .toISOString()
            .replace(/\.\d{3}Z$/, 'Z'),
          reason: 'restic_failed',
          lastSuccessAt: null,
        }),
      ),
    files: () => readdirSync(runDir),
  };
}

const code = (response: { json(): unknown }) => ErrorResponse.parse(response.json()).code;

describe('"Criar backup agora" de ponta a ponta', () => {
  it('1. pede, vê o backup andando, vê o resultado, e a Atividade mostra o autor', async () => {
    const rig = await createRig();

    const response = await rig.request('ana');

    expect(response.statusCode).toBe(202);
    expect(BackupRequestResponse.parse(response.json()).state).toBe('requested');
    await rig.tick();
    const running = await rig.list();
    expect(running.runs[0]).toMatchObject({ status: 'running', origin: 'manual' });
    expect(running.request).toBeNull();

    rig.clock.advance(4_000);
    await rig.finish();
    await rig.tick();

    const done = await rig.list();
    expect(done.runs[0]).toMatchObject({ status: 'success', origin: 'manual' });
    const trail = await rig.activity();
    expect(trail.map((item) => item.action)).toEqual([
      'backup.requested',
      'backup.request_succeeded',
    ]);
    expect(trail.every((item) => item.author.kind === 'user' && item.author.name === 'ana')).toBe(
      true,
    );
  });

  it('2. a falha do backup pedido tem o mesmo autor e vira a falha que o Painel mostra', async () => {
    const rig = await createRig();
    await rig.request('bea');
    await rig.tick();
    rig.scriptFails(rig.clock.now());
    rig.clock.advance(MINUTE);

    await rig.tick();

    const trail = await rig.activity();
    expect(trail.map((item) => item.action).sort()).toEqual([
      'backup.failed',
      'backup.request_failed',
      'backup.requested',
    ]);
    const result = trail.find((item) => item.action === 'backup.request_failed');
    expect(result?.author).toMatchObject({ kind: 'user', name: 'bea' });
    expect(result?.details).toMatchObject({ reason: 'restic_failed' });
    expect(trail.find((item) => item.action === 'backup.failed')?.author).toEqual({
      kind: 'system',
    });
    expect((await rig.list()).runs[0]).toMatchObject({ status: 'failure', origin: 'manual' });
  });

  it('3. duas pessoas pedindo ao mesmo tempo: uma vence e a outra é recusada sem deixar nada', async () => {
    const rig = await createRig();

    const [first, second] = await Promise.all([rig.request('ana'), rig.request('bea')]);

    expect([first.statusCode, second.statusCode].sort()).toEqual([202, 409]);
    const refused = first.statusCode === 409 ? first : second;
    expect(['BACKUP_ALREADY_REQUESTED', 'BACKUP_RUNNING']).toContain(code(refused));
    const trail = await rig.activity();
    expect(trail.map((item) => item.action)).toEqual(['backup.requested']);
  });

  it('4. recusa com o servidor ligado, com outra operação e dentro do intervalo, sem gravar nada', async () => {
    const rig = await createRig();
    rig.state.server = 'on';
    const on = await rig.request();
    expect(on.statusCode).toBe(409);
    expect(code(on)).toBe('INVALID_SERVER_STATE');

    rig.state.server = 'off';
    rig.state.operation = { id: 1 };
    const busy = await rig.request();
    expect(code(busy)).toBe('SERVER_BUSY');
    expect(await rig.activity()).toEqual([]);

    rig.state.operation = null;
    expect((await rig.request()).statusCode).toBe(202);
    rig.clock.advance(4_000);
    await rig.finish();
    await rig.tick();
    rig.clock.advance(10 * MINUTE);
    const soon = await rig.request();
    expect(soon.statusCode).toBe(429);
    expect(code(soon)).toBe('BACKUP_TOO_SOON');
    expect((await rig.list()).nextRequestAt).not.toBeNull();

    rig.clock.advance(60 * MINUTE);
    expect((await rig.request()).statusCode).toBe(202);
  });

  it('5. sem sessão a resposta é 401, e nada é deixado para o servidor', async () => {
    const rig = await createRig();

    const response = await rig.requestWithoutSession();

    expect(response.statusCode).toBe(401);
    expect(rig.files()).toEqual([]);
    expect(await rig.activity()).toEqual([]);
  });
});
