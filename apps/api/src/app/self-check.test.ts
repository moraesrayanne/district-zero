import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWriteGuard } from '../core/write-guard';
import { loadConfig } from '../platform/config';
import { createCapturedLogger } from '../platform/logger';
import { PROBE_PREFIX, runSelfCheck } from './self-check';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dz-self-check-'));
  for (const name of ['Server', 'Logs', 'workshop', 'steamapps', 'run']) {
    mkdirSync(path.join(root, name));
  }
  writeFileSync(path.join(root, 'Server', 'district.ini'), 'Mods=\n');
});

afterEach(() => {
  vi.restoreAllMocks();
  chmodSync(path.join(root, 'Server'), 0o755);
  rmSync(root, { recursive: true, force: true });
});

function configOf() {
  const result = loadConfig({
    NODE_ENV: 'test',
    DZ_DATA_DIR: path.join(root, 'data'),
    DZ_SERVER_DIR: path.join(root, 'Server'),
    DZ_LOGS_DIR: path.join(root, 'Logs'),
    DZ_WORKSHOP_DIR: path.join(root, 'workshop'),
    DZ_STEAMAPPS_DIR: path.join(root, 'steamapps'),
    DZ_RUN_DIR: path.join(root, 'run'),
    DZ_SERVER_NAME: 'district',
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

function check(options: { timeoutMs?: number } = {}) {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'info' });
  const result = runSelfCheck(configOf(), { logger: captured.logger, ...options });
  return { result, captured };
}

const snapshot = () => ({
  server: readdirSync(path.join(root, 'Server')),
  run: readdirSync(path.join(root, 'run')),
  logs: readdirSync(path.join(root, 'Logs')),
});

const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const onWindows = process.platform === 'win32';

describe('runSelfCheck', () => {
  it('passes with correct folders and leaves nothing behind', async () => {
    const before = snapshot();

    const { result, captured } = check();

    await expect(result).resolves.toEqual({ ok: true });
    expect(snapshot()).toEqual(before);
    expect(captured.lines().map((line) => line.msg)).toEqual(['self-check passed']);
  });

  it('reports a missing .ini and a missing logs folder', async () => {
    rmSync(path.join(root, 'Server', 'district.ini'));
    rmSync(path.join(root, 'Logs'), { recursive: true });

    const { result } = check();

    await expect(result).resolves.toEqual({
      ok: false,
      failures: [
        { dir: 'server', reason: 'INI_NOT_FOUND' },
        { dir: 'logs', reason: 'MISSING_DIR' },
      ],
    });
    expect(readdirSync(path.join(root, 'Server'))).toEqual([]);
  });

  it('reports a folder that is a file as missing', async () => {
    rmSync(path.join(root, 'run'), { recursive: true });
    writeFileSync(path.join(root, 'run'), '');

    await expect(check().result).resolves.toEqual({
      ok: false,
      failures: [{ dir: 'run', reason: 'MISSING_DIR' }],
    });
  });

  it('deletes probes left by an interrupted run before it starts', async () => {
    const leftovers = [
      path.join(root, 'Server', `${PROBE_PREFIX}old`),
      path.join(root, 'Server', `${PROBE_PREFIX}old.renamed`),
      path.join(root, 'run', `${PROBE_PREFIX}old`),
    ];
    for (const file of leftovers) writeFileSync(file, 'x');

    await expect(check().result).resolves.toEqual({ ok: true });

    for (const file of leftovers) expect(existsSync(file)).toBe(false);
    expect(readdirSync(path.join(root, 'Server'))).toEqual(['district.ini']);
  });

  it('counts a check that hangs as a TIMEOUT', async () => {
    const original = fs.readdir.bind(fs);
    vi.spyOn(fs, 'readdir').mockImplementation(((folder: string) =>
      folder === path.join(root, 'Logs')
        ? new Promise(() => undefined)
        : original(folder)) as never);

    const { result } = check({ timeoutMs: 100 });

    await expect(result).resolves.toEqual({
      ok: false,
      failures: [{ dir: 'logs', reason: 'TIMEOUT' }],
    });
  });

  it('logs only logical names and reasons, never a path', async () => {
    rmSync(path.join(root, 'Logs'), { recursive: true });

    const { result, captured } = check();
    await result;

    const lines = captured.lines();
    expect(lines.filter((line) => line.level === 50)).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      dir: 'logs',
      reason: 'MISSING_DIR',
      msg: 'self-check failed',
    });
    expect(captured.text()).not.toContain(root);
  });

  it.skipIf(onWindows || isRoot)(
    'blocks writes when the server folder cannot be written',
    async () => {
      chmodSync(path.join(root, 'Server'), 0o555);

      const outcome = await check().result;
      const guard = createWriteGuard(outcome);

      expect(outcome).toEqual({
        ok: false,
        failures: [{ dir: 'server', reason: 'NOT_WRITABLE' }],
      });
      expect(() => guard.assertWritable()).toThrow(
        expect.objectContaining({
          code: 'WRITES_BLOCKED',
          details: { failures: [{ dir: 'server', reason: 'NOT_WRITABLE' }] },
        }) as Error,
      );
    },
  );
});
