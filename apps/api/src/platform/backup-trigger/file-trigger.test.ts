import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../clock';
import { createFileBackupTrigger } from './file-trigger';
import { REQUEST_FILE_CONTENT, REQUEST_FILE_NAME, REQUEST_STALE_MS } from './request-file';

const NOW = new Date('2026-03-04T05:00:00.000Z');
const clock = createFakeClock(NOW);
const logger = { warn: vi.fn() };

let runDir: string;
const requestPath = () => path.join(runDir, REQUEST_FILE_NAME);
const trigger = (writeGuard = createWriteGuard({ ok: true })) =>
  createFileBackupTrigger({ runDir, writeGuard, clock, logger });
const age = (ms: number) => {
  const at = (NOW.getTime() - ms) / 1000;
  utimesSync(requestPath(), at, at);
};

beforeEach(() => {
  runDir = mkdtempSync(path.join(tmpdir(), 'dz-backup-trigger-'));
  clock.set(NOW);
  logger.warn.mockClear();
});
afterEach(() => rmSync(runDir, { recursive: true, force: true }));

describe('request', () => {
  it('leaves the fixed content in the request file and nothing else behind', async () => {
    await trigger().request();

    expect(readFileSync(requestPath(), 'utf8')).toBe(REQUEST_FILE_CONTENT);
    expect(REQUEST_FILE_CONTENT).toBe('request=1\n');
    expect(readdirSync(runDir)).toEqual([REQUEST_FILE_NAME]);
  });

  it.skipIf(process.platform === 'win32')(
    'is 640: no write for the group, nothing for others',
    async () => {
      await trigger().request();

      expect(statSync(requestPath()).mode & 0o777).toBe(0o640);
    },
  );

  it('does not write again when a request already waits', async () => {
    writeFileSync(requestPath(), 'made by someone else\n');
    age(60_000);

    await trigger().request();

    expect(readFileSync(requestPath(), 'utf8')).toBe('made by someone else\n');
    expect(readdirSync(runDir)).toEqual([REQUEST_FILE_NAME]);
  });

  it('refuses with WRITES_BLOCKED when the writes are blocked, leaving nothing', async () => {
    const blocked = createWriteGuard({
      ok: false,
      failures: [{ dir: 'run', reason: 'NOT_WRITABLE' }],
    });

    await expect(trigger(blocked).request()).rejects.toMatchObject({ code: 'WRITES_BLOCKED' });
    expect(readdirSync(runDir)).toEqual([]);
  });

  it('turns a failure to write into FILE_WRITE_FAILED, leaving nothing behind', async () => {
    rmSync(runDir, { recursive: true });

    await expect(trigger().request()).rejects.toMatchObject({ code: 'FILE_WRITE_FAILED' });
    expect(logger.warn).toHaveBeenCalledOnce();
    mkdirSync(runDir);
  });
});

describe('pending', () => {
  it('is null without a request', async () => {
    await expect(trigger().pending()).resolves.toBeNull();
  });

  it('says since when the request waits', async () => {
    await trigger().request();
    age(90_000);

    const since = await trigger().pending();

    expect(since?.getTime()).toBe(NOW.getTime() - 90_000);
  });
});

describe('cancelStale', () => {
  it('keeps a request that is still within the time', async () => {
    await trigger().request();
    age(REQUEST_STALE_MS - 1000);

    await trigger().cancelStale();

    await expect(trigger().pending()).resolves.not.toBeNull();
  });

  it('removes a request nobody picked up in time, and says so', async () => {
    await trigger().request();
    age(REQUEST_STALE_MS + 1000);

    await trigger().cancelStale();

    await expect(trigger().pending()).resolves.toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('does nothing without a request', async () => {
    await trigger().cancelStale();

    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('leaves a folder in the place of the request for the wrapper to move away', async () => {
    mkdirSync(requestPath());
    age(REQUEST_STALE_MS + 1000);

    await trigger().cancelStale();

    expect(statSync(requestPath()).isDirectory()).toBe(true);
  });

  it('refuses with WRITES_BLOCKED when the writes are blocked', async () => {
    const blocked = createWriteGuard({
      ok: false,
      failures: [{ dir: 'run', reason: 'NOT_WRITABLE' }],
    });

    await expect(trigger(blocked).cancelStale()).rejects.toMatchObject({ code: 'WRITES_BLOCKED' });
  });
});
