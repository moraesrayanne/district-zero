import { DiscardAllResponse, ErrorResponse, PendingChangesResponse } from '@dz/shared';
import { type ChangeIntent } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createChangesRepository, type ChangesRepository } from './repository';
import { createChangesRoutes } from './routes';
import { createChangesService } from './service';

const install = (workshopId: string): ChangeIntent => ({
  type: 'mod.install',
  workshopId,
  title: `Example ${workshopId}`,
  modIds: [`mod${workshopId}`],
  maps: [],
  requires: [],
});

let fixture: SecurityFixture;
let repository: ChangesRepository;
let ana: number;
let bia: number;
let cookie: string;
let app: ReturnType<typeof buildApp>;
let recorded: { actor: unknown; action: string; details?: unknown }[];
const cleanups: (() => Promise<void>)[] = [];

beforeEach(async () => {
  fixture = createSecurityFixture();
  ana = fixture.addUser('ana');
  bia = fixture.addUser('bia');
  cookie = await fixture.signIn(ana);
  recorded = [];
  const { logger } = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  repository = createChangesRepository(fixture.database.db, { clock: fixture.clock, logger });
  const unused = () => Promise.reject(new Error('not used by these routes'));
  const changes = createChangesService({
    repository,
    files: { readConfigFile: unused, snapshot: unused, replaceConfigFile: unused },
    users: {
      usernamesOf: (ids) =>
        Promise.resolve(new Map(ids.map((id) => [id, id === ana ? 'ana' : 'bia']))),
    },
    controller: { getState: unused },
    supervisor: { state: () => ({}) as never },
    executor: { runExclusive: unused },
    activity: {
      record: (input) => {
        recorded.push(input);
        return Promise.resolve();
      },
    },
    events: new EventBus(),
    logger,
  });
  app = buildApp({
    routes: [createChangesRoutes({ changes })],
    protection: fixture.protection,
  });
  cleanups.push(() => app.close());
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  fixture.cleanup();
});
const get = (url: string, headers: Record<string, string> = { cookie }) =>
  app.inject({ method: 'GET', url, headers });
const send = (method: 'DELETE' | 'POST', url: string, headers = fixture.browserHeaders(cookie)) =>
  app.inject({ method, url, headers });

describe('GET /api/changes', () => {
  it('lists the pending changes with their authors and dates, oldest first', async () => {
    await repository.addChange(install('100'), bia);
    await repository.addChange(install('200'), ana);

    const response = await get('/api/changes');

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const { pending } = PendingChangesResponse.parse(response.json());
    expect(pending.map((change) => [change.id, change.author])).toEqual([
      [1, { kind: 'user', id: bia, name: 'bia' }],
      [2, { kind: 'user', id: ana, name: 'ana' }],
    ]);
    expect(pending[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('answers an empty list when nothing is pending', async () => {
    const response = await get('/api/changes');

    expect(PendingChangesResponse.parse(response.json())).toEqual({ pending: [] });
  });

  it('answers 401 without a session', async () => {
    expect((await get('/api/changes', {})).statusCode).toBe(401);
  });
});

describe('DELETE /api/changes/:id', () => {
  it('discards, answers 204 and records who did it and whose it was', async () => {
    await repository.addChange(install('100'), bia);

    const response = await send('DELETE', '/api/changes/1');

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await repository.listPending()).toEqual([]);
    expect(recorded).toEqual([
      {
        actor: ana,
        action: 'changes.discarded',
        details: {
          count: 1,
          changes: [
            {
              id: 1,
              workshopId: '100',
              type: 'mod.install',
              title: 'Example 100',
              authorId: bia,
            },
          ],
        },
      },
    ]);
  });

  it('answers 409 CHANGE_NOT_PENDING the second time', async () => {
    await repository.addChange(install('100'), bia);
    await send('DELETE', '/api/changes/1');

    const response = await send('DELETE', '/api/changes/1');

    expect(response.statusCode).toBe(409);
    expect(ErrorResponse.parse(response.json()).code).toBe('CHANGE_NOT_PENDING');
  });

  it('answers 409 for a change of a set that is being applied', async () => {
    const { setId } = await repository.addChange(install('100'), bia);
    await repository.markApplying(setId, [], 3);

    const response = await send('DELETE', '/api/changes/1');

    expect(response.statusCode).toBe(409);
    expect(ErrorResponse.parse(response.json()).code).toBe('CHANGE_NOT_PENDING');
  });

  it('answers 404 for an id that does not exist', async () => {
    const response = await send('DELETE', '/api/changes/99');

    expect(response.statusCode).toBe(404);
    expect(ErrorResponse.parse(response.json()).code).toBe('NOT_FOUND');
  });

  it('answers 400 for an id that is not a number', async () => {
    expect((await send('DELETE', '/api/changes/abc')).statusCode).toBe(400);
  });

  it('answers 401 without a session and 403 without the CSRF headers', async () => {
    await repository.addChange(install('100'), bia);

    expect((await send('DELETE', '/api/changes/1', fixture.browserHeaders())).statusCode).toBe(401);
    expect((await send('DELETE', '/api/changes/1', { cookie })).statusCode).toBe(403);
    expect(await repository.listPending()).toHaveLength(1);
  });
});

describe('POST /api/changes/discard-all', () => {
  it('discards the changes of both people, and closes the set', async () => {
    await repository.addChange(install('100'), bia);
    await repository.addChange(install('200'), ana);

    const response = await send('POST', '/api/changes/discard-all');

    expect(response.statusCode).toBe(200);
    expect(DiscardAllResponse.parse(response.json())).toEqual({ discarded: 2 });
    expect(await repository.getOpenSet()).toBeNull();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ actor: ana, action: 'changes.discarded' });
  });

  it('answers zero, and not an error, when nothing is pending', async () => {
    const response = await send('POST', '/api/changes/discard-all');

    expect(response.statusCode).toBe(200);
    expect(DiscardAllResponse.parse(response.json())).toEqual({ discarded: 0 });
  });

  it('answers 401 without a session', async () => {
    expect(
      (await send('POST', '/api/changes/discard-all', fixture.browserHeaders())).statusCode,
    ).toBe(401);
  });
});
