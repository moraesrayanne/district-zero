import { BackupsResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { createBackupRoutes } from './routes';
import { createBackupRunsService } from './runs-service';
import { type HistoryRead } from './history-reader';
import { type BackupStatus } from './status';

let security: SecurityFixture;
let app: ReturnType<typeof buildApp>;
let cookie: string;
let history: HistoryRead;
let status: BackupStatus;

beforeEach(async () => {
  security = createSecurityFixture();
  cookie = await security.signIn(security.addUser('ana'));
  history = { kind: 'missing' };
  status = {
    state: 'unknown',
    reason: null,
    lastRun: null,
    lastSuccessAt: null,
    occurrenceKey: null,
  };
  app = buildApp({
    routes: [
      createBackupRoutes({
        runs: createBackupRunsService({
          history: { read: () => Promise.resolve(history) },
          backup: { getStatus: () => Promise.resolve(status) },
          clock: security.clock,
        }),
      }),
    ],
    protection: security.protection,
  });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  security.cleanup();
});

const get = (headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url: '/api/backups', headers });

describe('GET /api/backups', () => {
  it('needs a session', async () => {
    expect((await get()).statusCode).toBe(401);
  });

  it('answers in the contract and does not let the browser keep it', async () => {
    const startedAt = new Date(security.clock.now().getTime() - 6 * 60 * 60 * 1000);
    history = {
      kind: 'read',
      ignored: 0,
      runs: [
        {
          version: 1,
          status: 'success',
          startedAt,
          finishedAt: new Date(startedAt.getTime() + 240_000),
          sizeBytes: 123,
          origin: 'scheduled',
          removed: false,
        },
      ],
    };

    const response = await get({ cookie });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = BackupsResponse.parse(response.json());
    expect(body.historyAvailable).toBe(true);
    expect(body.runs).toHaveLength(1);
    expect(body.runs[0]).toMatchObject({ status: 'success', sizeBytes: 123 });
  });

  it('answers 200 with an empty list when the history file does not exist', async () => {
    const response = await get({ cookie });

    expect(response.statusCode).toBe(200);
    expect(BackupsResponse.parse(response.json())).toMatchObject({
      runs: [],
      historyAvailable: false,
    });
  });
});
