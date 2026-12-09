import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { type AddressInfo } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CSRF_HEADER, CSRF_HEADER_VALUE, ErrorResponse, HealthResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config';
import { DATABASE_FILE } from '../platform/db';
import { createApp } from './composition-root';

const SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'dz-app-test-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function configOf(env: Record<string, string> = {}) {
  const result = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DZ_DATA_DIR: dataDir,
    ...env,
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

// What a browser on the dev origin sends with a request that is not a GET.
const browserHeaders = (config: { publicOrigin: string }, cookie?: string) => ({
  origin: config.publicOrigin,
  [CSRF_HEADER.toLowerCase()]: CSRF_HEADER_VALUE,
  ...(cookie === undefined ? {} : { cookie }),
});

// Another connection to the database of a running app, as the CLI is: it writes a user and an
// active session straight into the tables and returns the cookie of that session.
function openSession(): string {
  const token = randomBytes(32).toString('base64url');
  const database = new DatabaseSync(path.join(dataDir, DATABASE_FILE));
  const now = Date.now();
  database
    .prepare(
      `INSERT INTO users (username, password_hash, must_change_password, password_changed_at,
                          created_at, updated_at) VALUES ('ana', 'x', 0, ?, ?, ?)`,
    )
    .run(now, now, now);
  database
    .prepare(
      `INSERT INTO sessions (token_hash, user_id, stage, created_at, last_used_at)
       VALUES (?, 1, 'active', ?, ?)`,
    )
    .run(createHash('sha256').update(token).digest('hex'), now, now);
  database.close();
  return `__Host-dz_session=${token}`;
}

const realEnv = {
  DZ_CONTROLLER_MODE: 'real',
  DZ_CONTROLLER_URL: 'http://127.0.0.1:1',
  DZ_CONTROLLER_SECRET: SECRET,
};

describe('createApp', () => {
  it('builds the app from the configuration alone', async () => {
    const app = await createApp(configOf());

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    const missing = await app.inject({ method: 'GET', url: '/api/nope' });

    expect(HealthResponse.safeParse(health.json()).success).toBe(true);
    expect(ErrorResponse.parse(missing.json()).code).toBe('NOT_FOUND');
    await app.close();
  });

  it('creates the database in the data folder and closes it with the app', async () => {
    const app = await createApp(configOf());
    const file = path.join(dataDir, DATABASE_FILE);

    expect(existsSync(file)).toBe(true);
    // The -wal file disappears only when the last connection closes.
    expect(existsSync(`${file}-wal`)).toBe(true);

    await app.close();

    expect(existsSync(`${file}-wal`)).toBe(false);
  });

  it('does not build the app when the database cannot be opened', async () => {
    await expect(
      createApp(configOf({ DZ_DATA_DIR: path.join(dataDir, 'x', '\0') })),
    ).rejects.toThrow(/pasta de dados|abrir o banco/);
  });

  it('starts with writes blocked when the self-check fails, and /api/health still answers', async () => {
    const app = await createApp(
      configOf({
        DZ_SERVER_DIR: path.join(dataDir, 'no-server'),
        DZ_LOGS_DIR: path.join(dataDir, 'no-logs'),
      }),
    );

    const health = await app.inject({ method: 'GET', url: '/api/health' });

    expect(health.statusCode).toBe(200);
    expect(HealthResponse.safeParse(health.json()).success).toBe(true);
    await app.close();
  });

  it('leaves no file behind in the folders when the self-check passes', async () => {
    const folders = Object.fromEntries(
      ['server', 'logs', 'workshop', 'steamapps', 'run'].map((name) => [
        name,
        path.join(dataDir, name),
      ]),
    );
    for (const folder of Object.values(folders)) mkdirSync(folder);
    writeFileSync(path.join(folders.server ?? '', 'district.ini'), 'Mods=\n');

    const app = await createApp(
      configOf({
        DZ_SERVER_DIR: folders.server ?? '',
        DZ_LOGS_DIR: folders.logs ?? '',
        DZ_WORKSHOP_DIR: folders.workshop ?? '',
        DZ_STEAMAPPS_DIR: folders.steamapps ?? '',
        DZ_RUN_DIR: folders.run ?? '',
      }),
    );

    expect(readdirSync(folders.server ?? '')).toEqual(['district.ini']);
    expect(readdirSync(folders.run ?? '')).toEqual([]);
    await app.close();
  });

  it('serves the event stream', async () => {
    const app = await createApp(configOf());
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}/api/events`;

    const refused = await fetch(url);
    const response = await fetch(url, { headers: { cookie: openSession() } });

    expect(refused.status).toBe(401);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    await response.body?.cancel();
    await app.close();
  });

  it('serves the simulator route in simulated mode, to a signed-in user only', async () => {
    const config = configOf({ DZ_CONTROLLER_MODE: 'simulated' });
    const app = await createApp(config);
    const put = (cookie?: string) =>
      app.inject({
        method: 'PUT',
        url: '/api/dev/simulator',
        headers: browserHeaders(config, cookie),
        payload: { scenario: 'hang', reset: true },
      });

    expect((await put()).statusCode).toBe(401);
    expect((await put(openSession())).statusCode).toBe(204);
    await app.close();
  });

  it('has no simulator route in real mode', async () => {
    const config = configOf(realEnv);
    const app = await createApp(config);

    const response = await app.inject({
      method: 'PUT',
      url: '/api/dev/simulator',
      headers: browserHeaders(config),
      payload: { scenario: 'hang' },
    });

    expect(response.statusCode).toBe(404);
    expect(ErrorResponse.parse(response.json()).code).toBe('NOT_FOUND');
    await app.close();
  });

  describe('protection of every route', () => {
    // The only routes a visitor without a session may reach (issues E3-07 and E3-03).
    const PUBLIC_ROUTES = [
      'GET /api/health',
      'HEAD /api/health',
      'GET /api/auth/session',
      'HEAD /api/auth/session',
      'POST /api/auth/login',
      'POST /api/auth/logout',
    ];

    // Every route of the real app, from its own routing table: a route of a new module shows up
    // here without anyone remembering to list it. The table is a tree, and a child line holds
    // only the rest of its parent's path (which may not start with a slash, as in `-failure`), so the indentation says which line is the parent.
    function registeredRoutes(app: Awaited<ReturnType<typeof createApp>>) {
      const routes: { method: 'GET' | 'POST'; url: string }[] = [];
      const parents: { column: number; path: string }[] = [];
      for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
        const found = /^([^\w/:-]*)([\w/:-]\S*)(?: \(([A-Z, ]+)\))?$/.exec(line);
        if (!found?.[2]) continue;
        const column = found[1]?.length ?? 0;
        while ((parents.at(-1)?.column ?? -1) >= column) parents.pop();
        const path = (parents.at(-1)?.path ?? '') + found[2];
        parents.push({ column, path });

        if (!found[3]) continue;
        const url = path.replace(/:\w+/g, 'x');
        for (const method of found[3].split(', ')) routes.push({ method: method as 'GET', url });
      }
      return routes;
    }

    it.each([
      ['simulated', {}],
      ['real', realEnv],
    ])(
      'refuses every route but the public ones without a session (%s mode)',
      async (_mode, env) => {
        const config = configOf(env);
        const app = await createApp(config);
        const routes = registeredRoutes(app);

        expect(routes.length).toBeGreaterThan(PUBLIC_ROUTES.length);
        for (const { method, url } of routes) {
          const name = `${method} ${url}`;
          const response = await app.inject({ method, url, headers: browserHeaders(config) });

          expect([name, response.statusCode === 401]).toEqual([
            name,
            !PUBLIC_ROUTES.includes(name),
          ]);
        }
        await app.close();
      },
    );

    it('refuses a request that is not a GET without the CSRF header, even on a public route', async () => {
      const config = configOf();
      const app = await createApp(config);

      const response = await app.inject({ method: 'POST', url: '/api/auth/logout' });

      expect(response.statusCode).toBe(403);
      expect(ErrorResponse.parse(response.json()).code).toBe('CSRF_REJECTED');
      await app.close();
    });

    it('takes the origin to compare from DZ_PUBLIC_ORIGIN', async () => {
      const config = configOf({ DZ_PUBLIC_ORIGIN: 'https://painel.example.test' });
      const app = await createApp(config);
      const logout = (origin: string) =>
        app.inject({
          method: 'POST',
          url: '/api/auth/logout',
          headers: { ...browserHeaders(config), origin },
        });

      expect((await logout('https://painel.example.test')).statusCode).toBe(204);
      expect((await logout('http://localhost:5173')).statusCode).toBe(403);
      await app.close();
    });
  });
});

describe('createApp and the files of the game', () => {
  const leftover = '.district.ini.dz-tmp-abc123';

  function folders(except: string[] = []) {
    const names = ['Server', 'Logs', 'workshop', 'steamapps', 'run'].filter(
      (name) => !except.includes(name),
    );
    for (const name of names) mkdirSync(path.join(dataDir, name));
    mkdirSync(path.join(dataDir, 'Server'), { recursive: true });
    writeFileSync(path.join(dataDir, 'Server', 'district.ini'), 'Mods=\n');
    writeFileSync(path.join(dataDir, 'Server', leftover), 'half');
    return configOf({
      DZ_DATA_DIR: path.join(dataDir, 'data'),
      DZ_SERVER_DIR: path.join(dataDir, 'Server'),
      DZ_LOGS_DIR: path.join(dataDir, 'Logs'),
      DZ_WORKSHOP_DIR: path.join(dataDir, 'workshop'),
      DZ_STEAMAPPS_DIR: path.join(dataDir, 'steamapps'),
      DZ_RUN_DIR: path.join(dataDir, 'run'),
    });
  }

  it('deletes what an interrupted write left in the folder of the server when it starts', async () => {
    mkdirSync(path.join(dataDir, 'data'));
    const app = await createApp(folders());

    await app.ready();

    expect(readdirSync(path.join(dataDir, 'Server'))).toEqual(['district.ini']);
    await app.close();
  });

  it('leaves the folder alone when the self-check blocked the writes', async () => {
    mkdirSync(path.join(dataDir, 'data'));
    const app = await createApp(folders(['run']));

    await app.ready();

    expect(readdirSync(path.join(dataDir, 'Server')).sort()).toEqual([leftover, 'district.ini']);
    await app.close();
  });
});
