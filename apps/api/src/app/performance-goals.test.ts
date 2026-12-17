import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  InstallModResponse,
  WorldChangesResponse,
} from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WORKSHOP_FIXTURES } from '../../test/workshop';
import { readSandboxVars } from '../core/lua';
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
  sandboxPath: string;
}

// The API with the simulator, listening on a free port. The folders of the host exist and pass the
// self-check, so the writes are not blocked; the Workshop is the recorded one over the synthetic
// folder of the tests.
async function startApp(sandboxVars?: string): Promise<RunningApp> {
  const folders = Object.fromEntries(
    ['server', 'logs', 'workshop', 'steamapps', 'run'].map((name) => [
      name,
      path.join(dataDir, name),
    ]),
  );
  for (const folder of Object.values(folders)) mkdirSync(folder);
  const iniPath = path.join(folders.server ?? '', 'district.ini');
  cpSync(INI_FIXTURE, iniPath);
  const sandboxPath = path.join(folders.server ?? '', 'district_SandboxVars.lua');
  if (sandboxVars === undefined) cpSync(SANDBOX_VARS_FIXTURE, sandboxPath);
  else writeFileSync(sandboxPath, sandboxVars);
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
    sandboxPath,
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

const WORLD_OPTIONS = 330;
const WORLD_TABLES = 6;
const OPTIONS_PER_TABLE = 30;

// One option as the game writes it, with a comment in the format of the real file: a whole number,
// a decimal, a yes-or-no, a list or a text, in turn.
function worldOption(name: string, index: number, indent: string): string {
  switch (index % 5) {
    case 0:
      return `${indent}-- A whole number. Min: 0 Max: 1000 Default: 10\n${indent}${name} = 10,\n`;
    case 1:
      return `${indent}-- A decimal. Min: 0.00 Max: 4.00 Default: 0.80\n${indent}${name} = 0.8,\n`;
    case 2:
      return `${indent}-- Yes or no.\n${indent}${name} = true,\n`;
    case 3:
      return [
        `${indent}-- Pick one. Default = Normal`,
        `${indent}-- 1 = Low`,
        `${indent}-- 2 = Normal`,
        `${indent}-- 3 = High`,
        `${indent}${name} = 2,\n`,
      ].join('\n');
    default:
      return `${indent}-- A text.\n${indent}${name} = "",\n`;
  }
}

// A SandboxVars.lua of 330 options, made here and never saved in Git: the game ones at the root, then
// a few tables, like the mods add.
function worldWith330Options(): string {
  const root = WORLD_OPTIONS - 1 - WORLD_TABLES * OPTIONS_PER_TABLE;
  const lines = ['SandboxVars = {', '    VERSION = 6,'];
  for (let index = 0; index < root; index += 1) {
    lines.push(worldOption(`Option${String(index).padStart(3, '0')}`, index, '    ').trimEnd());
  }
  for (let table = 0; table < WORLD_TABLES; table += 1) {
    lines.push(`    Table${table} = {`);
    for (let index = 0; index < OPTIONS_PER_TABLE; index += 1) {
      lines.push(worldOption(`Item${String(index).padStart(2, '0')}`, index, '        ').trimEnd());
    }
    lines.push('    },');
  }
  lines.push('}', '');
  return lines.join('\n');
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

  it(
    `confirms the write of 1 and of 20 options of the Mundo, in a file of ${WORLD_OPTIONS}, within ${WRITE_BUDGET_MS} ms`,
    { timeout: 20_000 },
    async () => {
      const text = worldWith330Options();
      expect(readSandboxVars(text)).toHaveLength(WORLD_OPTIONS);
      const running = await startApp(text);
      const { app, base, cookie } = running;
      const save = async (changes: { key: string; value: number }[]) => {
        const requestedAt = Date.now();
        const response = await fetch(`${base}/api/world/changes`, {
          method: 'POST',
          headers: writeHeaders(running),
          body: JSON.stringify({ changes }),
        });
        const elapsed = Date.now() - requestedAt;
        expect(response.status).toBe(200);
        expect(WorldChangesResponse.parse(await response.json())).toMatchObject({
          result: 'applied',
        });
        return elapsed;
      };
      // The whole numbers at the root: Option000, Option005, Option010 and so on.
      const wholeNumbers = (count: number, value: number) =>
        Array.from({ length: count }, (_, index) => ({
          key: `Option${String(index * 5).padStart(3, '0')}`,
          value,
        }));

      try {
        await expect
          .poll(
            async () => {
              const response = await fetch(`${base}/api/server`, { headers: { cookie } });
              return ((await response.json()) as { status: string }).status;
            },
            { timeout: 10_000, interval: 100 },
          )
          .toBe('off');

        const one = await save(wholeNumbers(1, 20));
        const twenty = await save(wholeNumbers(20, 30));

        expect(readFileSync(running.sandboxPath, 'utf8')).toContain('Option095 = 30,');
        expect(one).toBeLessThanOrEqual(WRITE_BUDGET_MS);
        expect(twenty).toBeLessThanOrEqual(WRITE_BUDGET_MS);
      } finally {
        await app.close();
      }
    },
  );
});
