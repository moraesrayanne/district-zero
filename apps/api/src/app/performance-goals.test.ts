import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CSRF_HEADER, CSRF_HEADER_VALUE, InstallModResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WORKSHOP_FIXTURES } from '../../test/workshop';
import { loadConfig } from '../platform/config';
import { DATABASE_FILE } from '../platform/db';
import { createApp } from './composition-root';

// Goals of PRD section 9 that CI can prove without a browser, with the real clock (no fake
// timers). The state reaches the screen in 5 s and a write is confirmed in 2 s; the API leaves
// 0.5 s of each for the screen. The ceilings are not raised to quiet a flaky run: find the cause.
const STATE_BUDGET_MS = 4_500;
const WRITE_BUDGET_MS = 1_500;
const SANDBOX_VARS_FIXTURE = new URL('../../test/fixtures/lua/sandbox-vars.lua', import.meta.url);
const INI_FIXTURE = new URL('../../test/fixtures/ini/district.ini', import.meta.url);

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'dz-goals-test-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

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

interface ServerStateEvent {
  status: string;
}

// Reads the event stream until `wanted` accepts a server.state event; answers the time it took.
async function waitForState(
  body: ReadableStream<Uint8Array>,
  wanted: (state: ServerStateEvent) => boolean,
  since: number,
): Promise<number> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error('the event stream ended before the state arrived');
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const type = /^event: (.+)$/m.exec(frame)?.[1];
      const data = /^data: (.+)$/m.exec(frame)?.[1];
      if (type !== 'server.state' || data === undefined) continue;
      if (wanted(JSON.parse(data) as ServerStateEvent)) {
        const elapsed = Date.now() - since;
        await reader.cancel();
        return elapsed;
      }
    }
  }
}

interface RunningApp {
  app: Awaited<ReturnType<typeof createApp>>;
  base: string;
  cookie: string;
  origin: string;
  iniPath: string;
}

// The API with the simulator, listening on a free port. The folders of the host exist and pass the
// self-check, so the writes are not blocked; the Workshop is the recorded one over the synthetic
// folder of the tests.
async function startApp(): Promise<RunningApp> {
  const folders = Object.fromEntries(
    ['server', 'logs', 'workshop', 'steamapps', 'run'].map((name) => [
      name,
      path.join(dataDir, name),
    ]),
  );
  for (const folder of Object.values(folders)) mkdirSync(folder);
  const iniPath = path.join(folders.server ?? '', 'district.ini');
  cpSync(INI_FIXTURE, iniPath);
  cpSync(SANDBOX_VARS_FIXTURE, path.join(folders.server ?? '', 'district_SandboxVars.lua'));
  cpSync(WORKSHOP_FIXTURES, folders.workshop ?? '', { recursive: true });
  const result = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DZ_DATA_DIR: dataDir,
    DZ_CONTROLLER_MODE: 'simulated',
    DZ_STEAM_MODE: 'recorded',
    DZ_SERVER_DIR: folders.server ?? '',
    DZ_LOGS_DIR: folders.logs ?? '',
    DZ_WORKSHOP_DIR: folders.workshop ?? '',
    DZ_STEAMAPPS_DIR: folders.steamapps ?? '',
    DZ_RUN_DIR: folders.run ?? '',
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  const app = await createApp(result.config);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  return {
    app,
    base: `http://127.0.0.1:${port}`,
    cookie: openSession(),
    origin: result.config.publicOrigin,
    iniPath,
  };
}

function writeHeaders({ cookie, origin }: RunningApp): Record<string, string> {
  return {
    cookie,
    origin,
    [CSRF_HEADER.toLowerCase()]: CSRF_HEADER_VALUE,
    'content-type': 'application/json',
  };
}

describe('performance goals of the API (PRD section 9), with the simulator', () => {
  it(
    `delivers the new state on /api/events within ${STATE_BUDGET_MS} ms of the change`,
    { timeout: 15_000 },
    async () => {
      const running = await startApp();
      const { app, base, cookie } = running;

      const stream = await fetch(`${base}/api/events`, { headers: { cookie } });
      if (!stream.body) throw new Error('no event stream');
      const changedAt = Date.now();
      const start = await fetch(`${base}/api/server/start`, {
        method: 'POST',
        headers: writeHeaders(running),
        body: '{}',
      });
      try {
        expect(start.status).toBe(202);
        const elapsed = await waitForState(
          stream.body,
          ({ status }) => status === 'starting' || status === 'updating',
          changedAt,
        );
        expect(elapsed).toBeLessThanOrEqual(STATE_BUDGET_MS);
      } finally {
        await stream.body.cancel().catch(() => undefined);
        await app.close();
      }
    },
  );

  it(
    `confirms a write with the server off within ${WRITE_BUDGET_MS} ms of the request`,
    { timeout: 15_000 },
    async () => {
      const running = await startApp();
      const { app, base, cookie } = running;
      try {
        // The first poll of the supervisor says the server is off; until then a write would wait.
        await expect
          .poll(
            async () => {
              const response = await fetch(`${base}/api/server`, { headers: { cookie } });
              return ((await response.json()) as { status: string }).status;
            },
            { timeout: 10_000, interval: 100 },
          )
          .toBe('off');

        const requestedAt = Date.now();
        const response = await fetch(`${base}/api/mods`, {
          method: 'POST',
          headers: writeHeaders(running),
          body: JSON.stringify({
            workshopId: '1000000002',
            modIds: ['ExampleLib'],
            mapFolders: [],
          }),
        });
        const elapsed = Date.now() - requestedAt;

        expect(response.status).toBe(200);
        expect(InstallModResponse.parse(await response.json()).result).toBe('applied');
        expect(readFileSync(running.iniPath, 'utf8')).toContain('ExampleLib');
        expect(elapsed).toBeLessThanOrEqual(WRITE_BUDGET_MS);
      } finally {
        await app.close();
      }
    },
  );
});
