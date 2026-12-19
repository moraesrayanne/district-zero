import { ErrorResponse, RemovalCheckResponse, RemoveModResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { AppError } from '../../core/errors/app-error';
import { createModsRoutes } from './routes';
import { type ModsService } from './service';

const CHECK = {
  workshopId: '1000000002',
  title: 'Example Library',
  modIds: ['ExampleLib'],
  blocked: null,
  dependents: [{ workshopId: '1000000001', title: 'Example Vehicle Pack' }],
  backup: { recent: true, lastSuccessAt: '2026-01-01T06:03:00.000Z' },
  outcome: 'apply_now',
} as const;

let fixture: SecurityFixture;
let ana: number;
let cookie: string;
const cleanups: (() => Promise<void>)[] = [];

beforeEach(async () => {
  fixture = createSecurityFixture();
  ana = fixture.addUser('ana');
  cookie = await fixture.signIn(ana);
});
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((close) => close()));
  fixture.cleanup();
});

function build() {
  const checkRemoval = vi.fn<ModsService['checkRemoval']>(() =>
    Promise.resolve({ ...CHECK, modIds: [...CHECK.modIds], dependents: [...CHECK.dependents] }),
  );
  const removeMod = vi.fn<ModsService['removeMod']>(() =>
    Promise.resolve({
      result: 'applied',
      changeId: 4,
      warnings: [],
      copyCreatedAt: '2026-01-02T12:00:00.000Z',
      dependents: [...CHECK.dependents],
    }),
  );
  const app = buildApp({
    routes: [
      createModsRoutes({
        mods: {
          search: vi.fn(),
          details: vi.fn(),
          listInstalled: vi.fn(),
          checkInstall: vi.fn(),
          installMod: vi.fn(),
          checkRemoval,
          removeMod,
        },
      }),
    ],
    protection: fixture.protection,
  });
  cleanups.push(() => app.close());
  const remove = (payload: unknown, headers = fixture.browserHeaders(cookie), id = '1000000002') =>
    app.inject({
      method: 'POST',
      url: `/api/mods/${id}/remove`,
      payload: payload as object,
      headers,
    });
  return { app, checkRemoval, removeMod, remove };
}

describe('GET /api/mods/:workshopId/removal-check', () => {
  it('answers the check in the contract, never stored by the browser', async () => {
    const { app, checkRemoval } = build();

    const response = await app.inject({
      method: 'GET',
      url: '/api/mods/1000000002/removal-check',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(RemovalCheckResponse.parse(response.json())).toEqual(CHECK);
    expect(checkRemoval).toHaveBeenCalledExactlyOnceWith('1000000002');
  });

  it('answers 401 without a session and 400 for a bad id', async () => {
    const { app } = build();

    const withoutSession = await app.inject({
      method: 'GET',
      url: '/api/mods/1000000002/removal-check',
    });
    const bad = await app.inject({
      method: 'GET',
      url: '/api/mods/12ab/removal-check',
      headers: { cookie },
    });

    expect(withoutSession.statusCode).toBe(401);
    expect(bad.statusCode).toBe(400);
  });

  it('answers the errors of the check with their status', async () => {
    const { app, checkRemoval } = build();
    checkRemoval.mockRejectedValueOnce(new AppError('MOD_NOT_INSTALLED'));
    checkRemoval.mockRejectedValueOnce(new AppError('MOD_HAS_PENDING_CHANGE'));
    const get = () =>
      app.inject({ method: 'GET', url: '/api/mods/1000000002/removal-check', headers: { cookie } });

    expect((await get()).statusCode).toBe(404);
    expect((await get()).statusCode).toBe(409);
  });
});

describe('POST /api/mods/:workshopId/remove', () => {
  it('removes with the acknowledgment alone, without asking for a password', async () => {
    const { removeMod, remove } = build();

    const response = await remove({ acknowledgeDataLoss: true });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(RemoveModResponse.parse(response.json())).toMatchObject({
      result: 'applied',
      copyCreatedAt: '2026-01-02T12:00:00.000Z',
    });
    expect(removeMod).toHaveBeenCalledExactlyOnceWith({
      actor: { kind: 'user', id: ana, name: 'ana' },
      ip: expect.any(String) as string,
      workshopId: '1000000002',
    });
  });

  it.each([
    ['without acknowledgeDataLoss', {}],
    ['with acknowledgeDataLoss false', { acknowledgeDataLoss: false }],
    [
      'with a password, which the contract no longer has',
      { acknowledgeDataLoss: true, password: 'x' },
    ],
    ['with a field beyond the contract', { acknowledgeDataLoss: true, x: 1 }],
  ])('answers 400 VALIDATION_ERROR %s', async (_name, payload) => {
    const { removeMod, remove } = build();

    const response = await remove(payload);

    expect(response.statusCode).toBe(400);
    expect(ErrorResponse.parse(response.json()).code).toBe('VALIDATION_ERROR');
    expect(removeMod).not.toHaveBeenCalled();
  });

  it('answers 401 without a session and 403 without the CSRF headers', async () => {
    const { removeMod, remove } = build();
    const body = { acknowledgeDataLoss: true };

    expect((await remove(body, fixture.browserHeaders())).statusCode).toBe(401);
    expect((await remove(body, { cookie })).statusCode).toBe(403);
    expect(removeMod).not.toHaveBeenCalled();
  });

  it.each([
    ['MOD_PROVIDES_MAP_IN_USE', 409],
    ['NO_RECENT_BACKUP', 409],
    ['MOD_HAS_PENDING_CHANGE', 409],
    ['MOD_NOT_INSTALLED', 404],
  ] as const)('answers %s with %i', async (code, status) => {
    const { removeMod, remove } = build();
    removeMod.mockRejectedValueOnce(new AppError(code));

    const response = await remove({ acknowledgeDataLoss: true });

    expect(response.statusCode).toBe(status);
    expect(ErrorResponse.parse(response.json()).code).toBe(code);
  });
});
