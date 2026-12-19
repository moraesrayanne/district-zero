import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { symlinkSync, writeFileSync, chmodSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SelfCheckResult } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../clock';
import { createCapturedLogger } from '../logger';
import { createServerFiles, KEPT_COPIES, TEMPORARY_PREFIX } from './index';

const ORIGINAL = 'Mods=a\nPassword=senha-senha-senha\nWorkshopItems=1\nMap=Muldraugh, KY\n';
const NEW_TEXT = 'Mods=a;b\nPassword=senha-senha-senha\nWorkshopItems=1;2\nMap=Muldraugh, KY\n';
const BOM = String.fromCharCode(0xfeff);
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const onLinux = process.platform === 'linux';

let root: string;
let serverDir: string;
let dataDir: string;
let serverIni: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dz-files-'));
  serverDir = path.join(root, 'Server');
  dataDir = path.join(root, 'data');
  mkdirSync(serverDir);
  mkdirSync(dataDir);
  serverIni = path.join(serverDir, 'district.ini');
  writeFileSync(serverIni, ORIGINAL);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function build(result: SelfCheckResult = { ok: true }, keepCopies?: number) {
  const clock = createFakeClock();
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const files = createServerFiles({
    serverDir,
    dataDir,
    serverName: 'district',
    writeGuard: createWriteGuard(result),
    clock,
    logger: captured.logger,
    keepCopies,
  });
  return { files, clock, captured };
}

const copiesFolder = () => path.join(dataDir, 'file-copies', 'serverIni');
const copies = () => (readdirSync(copiesFolder(), { withFileTypes: false }) as string[]).sort();
const serverEntries = () => readdirSync(serverDir);

async function failure(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('Expected an AppError');
}

describe('readConfigFile', () => {
  it('gives the text and the hash of the bytes', async () => {
    const { files } = build();

    expect(await files.readConfigFile('serverIni')).toEqual({
      text: ORIGINAL,
      sha256: sha(ORIGINAL),
    });
  });

  it('keeps the BOM in the text and counts it in the hash', async () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(ORIGINAL)]);
    writeFileSync(serverIni, bytes);
    const { files } = build();

    const read = await files.readConfigFile('serverIni');

    expect(read.text).toBe(`${BOM}${ORIGINAL}`);
    expect(read.sha256).toBe(sha(bytes));
  });

  it('refuses bytes that are not UTF-8', async () => {
    writeFileSync(serverIni, Buffer.from([0x4d, 0x6f, 0x64, 0x73, 0x3d, 0xff, 0xfe, 0x0a]));
    const { files } = build();

    expect((await failure(files.readConfigFile('serverIni'))).code).toBe('INI_UNREADABLE');
  });

  it('refuses a file that is not there, and a folder in its place', async () => {
    const { files } = build();
    rmSync(serverIni);
    expect((await failure(files.readConfigFile('serverIni'))).code).toBe('INI_UNREADABLE');

    mkdirSync(serverIni);
    expect((await failure(files.readConfigFile('serverIni'))).code).toBe('INI_UNREADABLE');
  });

  it('refuses a link in the place of the file', async () => {
    const target = path.join(root, 'elsewhere.ini');
    writeFileSync(target, ORIGINAL);
    rmSync(serverIni);
    try {
      symlinkSync(target, serverIni);
    } catch {
      return; // Windows without the privilege to link.
    }
    const { files } = build();

    expect((await failure(files.readConfigFile('serverIni'))).code).toBe('INI_UNREADABLE');
  });
});

describe('replaceConfigFile', () => {
  it('writes the new content, keeps the mode, leaves no temporary and keeps a copy of the old one', async () => {
    chmodSync(serverIni, 0o640);
    const modeBefore = statSync(serverIni).mode & 0o7777;
    const { files, clock } = build();

    const result = await files.replaceConfigFile('serverIni', {
      expectedSha256: sha(ORIGINAL),
      text: NEW_TEXT,
    });

    expect(readFileSync(serverIni, 'utf8')).toBe(NEW_TEXT);
    expect(result.sha256).toBe(sha(NEW_TEXT));
    expect(statSync(serverIni).mode & 0o7777).toBe(modeBefore);
    expect(serverEntries()).toEqual(['district.ini']);
    const [copy] = copies();
    expect(copies()).toHaveLength(1);
    expect(copy).toMatch(/^\d{8}T\d{9}Z-[0-9a-f]{8}\.bak$/);
    expect(copy).toContain(result.copyId);
    expect(result.createdAt).toEqual(clock.now());
    expect(readFileSync(path.join(copiesFolder(), copy as string), 'utf8')).toBe(ORIGINAL);
  });

  it('keeps the bytes it writes as they are, with the BOM and the line breaks', async () => {
    const original = Buffer.from(`${BOM}Mods=a\r\nMap=m\r\n`);
    writeFileSync(serverIni, original);
    const { files } = build();

    await files.replaceConfigFile('serverIni', {
      expectedSha256: sha(original),
      text: `${BOM}Mods=b\r\nMap=m\r\n`,
    });

    expect(readFileSync(serverIni)).toEqual(Buffer.from(`${BOM}Mods=b\r\nMap=m\r\n`));
  });

  it('refuses when the file changed since it was read, and touches nothing, not even a copy', async () => {
    const { files } = build();

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha('another'), text: NEW_TEXT }),
    );

    expect(error.code).toBe('FILE_CHANGED');
    expect(readFileSync(serverIni, 'utf8')).toBe(ORIGINAL);
    expect(serverEntries()).toEqual(['district.ini']);
    expect(() => readdirSync(path.join(dataDir, 'file-copies'))).toThrow();
  });

  it('says it changed, and never creates the file, when it is gone', async () => {
    const { files } = build();
    rmSync(serverIni);

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );

    expect(error.code).toBe('FILE_CHANGED');
    expect(serverEntries()).toEqual([]);
  });

  it('keeps the original and removes the temporary when the rename fails', async () => {
    const { files } = build();
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('simulated'));

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );

    expect(error.code).toBe('FILE_WRITE_FAILED');
    expect(readFileSync(serverIni, 'utf8')).toBe(ORIGINAL);
    expect(serverEntries()).toEqual(['district.ini']);
  });

  it('keeps the original and removes the temporary when writing the temporary fails', async () => {
    const { files } = build();
    const real = fs.open.bind(fs);
    vi.spyOn(fs, 'open').mockImplementation(async (file, ...rest) => {
      const handle = await real(file, ...(rest as [string]));
      if (!String(file).includes(TEMPORARY_PREFIX)) return handle;
      vi.spyOn(handle, 'sync').mockRejectedValueOnce(new Error('disk full'));
      return handle;
    });

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );

    expect(error.code).toBe('FILE_WRITE_FAILED');
    expect(readFileSync(serverIni, 'utf8')).toBe(ORIGINAL);
    expect(serverEntries()).toEqual(['district.ini']);
  });

  it('writes nothing when the copy cannot be made', async () => {
    writeFileSync(path.join(dataDir, 'file-copies'), 'a file where the folder should be');
    const { files } = build();

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );

    expect(error.code).toBe('FILE_WRITE_FAILED');
    expect(readFileSync(serverIni, 'utf8')).toBe(ORIGINAL);
    expect(serverEntries()).toEqual(['district.ini']);
  });

  it('keeps only the 20 most recent copies after 25 writes', async () => {
    const { files, clock } = build();
    let text = ORIGINAL;
    const ids: string[] = [];

    for (let round = 0; round < 25; round += 1) {
      const next = `Mods=${round}\n`;
      const { copyId } = await files.replaceConfigFile('serverIni', {
        expectedSha256: sha(text),
        text: next,
      });
      ids.push(copyId);
      text = next;
      clock.advance(1000);
    }

    expect(KEPT_COPIES).toBe(20);
    const names = copies();
    expect(names).toHaveLength(20);
    expect(names.map((name) => name.slice(-12, -4))).toEqual(ids.slice(5));
    // The oldest kept one holds the content that the 6th write replaced.
    expect(readFileSync(path.join(copiesFolder(), names[0] as string), 'utf8')).toBe('Mods=4\n');
  }, 30_000);

  it('orders the copies of one millisecond in the order they were made', async () => {
    const { files } = build(undefined, 3);
    let text = ORIGINAL;
    const ids: string[] = [];

    for (let round = 0; round < 6; round += 1) {
      const next = `Mods=${round}\n`;
      ids.push(
        (await files.replaceConfigFile('serverIni', { expectedSha256: sha(text), text: next }))
          .copyId,
      );
      text = next;
    }

    expect(copies().map((name) => name.slice(-12, -4))).toEqual(ids.slice(3));
  });

  it('writes nothing and says so when the writes are blocked', async () => {
    const { files } = build({
      ok: false,
      failures: [{ dir: 'server', reason: 'RENAME_FAILED' }],
    });

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );

    expect(error.code).toBe('WRITES_BLOCKED');
    expect(readFileSync(serverIni, 'utf8')).toBe(ORIGINAL);
    expect(serverEntries()).toEqual(['district.ini']);
    expect(() => readdirSync(path.join(dataDir, 'file-copies'))).toThrow();
  });

  it('does not write over a link in the place of the file', async () => {
    const target = path.join(root, 'elsewhere.ini');
    writeFileSync(target, ORIGINAL);
    rmSync(serverIni);
    try {
      symlinkSync(target, serverIni);
    } catch {
      return;
    }
    const { files } = build();

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );

    expect(error.code).toBe('FILE_CHANGED');
    expect(readFileSync(target, 'utf8')).toBe(ORIGINAL);
  });

  it('does one write at a time, so two together give one success and one FILE_CHANGED', async () => {
    const { files } = build();
    const change = { expectedSha256: sha(ORIGINAL), text: NEW_TEXT };

    const results = await Promise.allSettled([
      files.replaceConfigFile('serverIni', change),
      files.replaceConfigFile('serverIni', { ...change, text: 'Mods=z\n' }),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(readFileSync(serverIni, 'utf8')).toBe(NEW_TEXT);
    expect(copies()).toHaveLength(1);
  });

  it.skipIf(!onLinux)('keeps the copies private: 0600 in a 0700 folder', async () => {
    const { files } = build();

    await files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT });

    expect(statSync(copiesFolder()).mode & 0o777).toBe(0o700);
    const [copy] = copies();
    expect(statSync(path.join(copiesFolder(), copy as string)).mode & 0o777).toBe(0o600);
  });

  it('never puts a path or what the file says in an error or in the log', async () => {
    const { files, captured } = build();
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error(`failed on ${serverIni}`));

    const error = await failure(
      files.replaceConfigFile('serverIni', { expectedSha256: sha(ORIGINAL), text: NEW_TEXT }),
    );
    await files.snapshot('serverIni', 'restart');

    for (const text of [error.message, JSON.stringify(error.details ?? null), captured.text()]) {
      expect(text).not.toContain(root);
      expect(text).not.toContain('senha-senha-senha');
    }
  });
});

describe('snapshot', () => {
  it('copies the file as it is without writing it, and logs only the name and the reason', async () => {
    const { files, captured } = build();

    const { copyId } = await files.snapshot('serverIni', 'restart');

    expect(readFileSync(serverIni, 'utf8')).toBe(ORIGINAL);
    expect(serverEntries()).toEqual(['district.ini']);
    const [copy] = copies();
    expect(copy).toContain(copyId);
    expect(readFileSync(path.join(copiesFolder(), copy as string), 'utf8')).toBe(ORIGINAL);
    expect(captured.lines()).toContainEqual(
      expect.objectContaining({ file: 'serverIni', reason: 'restart', copyId }),
    );
  });

  it('is blocked like a write, and refuses a file it cannot read', async () => {
    const blocked = build({ ok: false, failures: [{ dir: 'server', reason: 'NOT_WRITABLE' }] });
    expect((await failure(blocked.files.snapshot('serverIni', 'restart'))).code).toBe(
      'WRITES_BLOCKED',
    );

    const { files } = build();
    rmSync(serverIni);
    expect((await failure(files.snapshot('serverIni', 'restart'))).code).toBe('INI_UNREADABLE');
  });

  it('also keeps only the most recent copies', async () => {
    const { files } = build(undefined, 2);

    for (let round = 0; round < 4; round += 1) await files.snapshot('serverIni', 'restart');

    expect(copies()).toHaveLength(2);
  });
});

// The same guarantees for each file of the game: they share the folder, not the copies.
describe.each([
  ['serverIni', 'district.ini'],
  ['sandboxVars', 'district_SandboxVars.lua'],
] as const)('the %s file', (name, fileName) => {
  const file = () => path.join(serverDir, fileName);
  const own = () => path.join(dataDir, 'file-copies', name);
  const LUA_ORIGINAL = 'SandboxVars = {\n    Zombies = 4,\n}\n';
  const LUA_NEW = 'SandboxVars = {\n    Zombies = 3,\n}\n';
  const before = name === 'sandboxVars' ? LUA_ORIGINAL : ORIGINAL;
  const after = name === 'sandboxVars' ? LUA_NEW : NEW_TEXT;

  beforeEach(() => {
    writeFileSync(file(), before);
  });

  it('reads, replaces and reads again, keeping the old content in a copy of this file only', async () => {
    chmodSync(file(), 0o640);
    const modeBefore = statSync(file()).mode & 0o7777;
    const { files } = build();

    const content = await files.readConfigFile(name);
    expect(content).toEqual({ text: before, sha256: sha(before) });

    const result = await files.replaceConfigFile(name, {
      expectedSha256: content.sha256,
      text: after,
    });

    expect(result.sha256).toBe(sha(after));
    expect((await files.readConfigFile(name)).text).toBe(after);
    expect(statSync(file()).mode & 0o7777).toBe(modeBefore);
    expect(readdirSync(serverDir).filter((entry) => entry.includes(TEMPORARY_PREFIX))).toEqual([]);
    const kept = readdirSync(own());
    expect(kept).toHaveLength(1);
    expect(readFileSync(path.join(own(), kept[0] as string), 'utf8')).toBe(before);
  });

  it('says it changed, and touches nothing, when the file changed after it was read', async () => {
    const { files } = build();
    const { sha256 } = await files.readConfigFile(name);
    writeFileSync(file(), 'changed by the game\n');

    expect(
      (await failure(files.replaceConfigFile(name, { expectedSha256: sha256, text: after }))).code,
    ).toBe('FILE_CHANGED');
    expect(readFileSync(file(), 'utf8')).toBe('changed by the game\n');
    expect(() => readdirSync(own())).toThrow();
  });

  it('never creates the file: it is unreadable when missing', async () => {
    const { files } = build();
    const { sha256 } = await files.readConfigFile(name);
    rmSync(file());

    expect((await failure(files.readConfigFile(name))).code).toBe('INI_UNREADABLE');
    expect((await failure(files.snapshot(name, 'restart'))).code).toBe('INI_UNREADABLE');
    expect(
      (await failure(files.replaceConfigFile(name, { expectedSha256: sha256, text: after }))).code,
    ).toBe('FILE_CHANGED');
    expect(readdirSync(serverDir)).not.toContain(fileName);
  });

  it('is blocked, in every operation, while the writes are blocked', async () => {
    const { files } = build({ ok: false, failures: [{ dir: 'server', reason: 'NOT_WRITABLE' }] });

    expect((await failure(files.snapshot(name, 'restart'))).code).toBe('WRITES_BLOCKED');
    expect(
      (await failure(files.replaceConfigFile(name, { expectedSha256: sha(before), text: after })))
        .code,
    ).toBe('WRITES_BLOCKED');
    expect(readFileSync(file(), 'utf8')).toBe(before);
  });

  it('keeps the 20 most recent copies of this file and never touches the copies of the other', async () => {
    const { files, clock } = build();
    const other = name === 'serverIni' ? 'sandboxVars' : 'serverIni';
    const otherFile =
      name === 'serverIni'
        ? path.join(serverDir, 'district_SandboxVars.lua')
        : path.join(serverDir, 'district.ini');
    writeFileSync(otherFile, 'other\n');
    const otherCopy = await files.snapshot(other, 'restart');

    let text = before;
    for (let round = 0; round < 21; round += 1) {
      const next = `${before}-- ${round}\n`;
      await files.replaceConfigFile(name, { expectedSha256: sha(text), text: next });
      text = next;
      clock.advance(1000);
    }

    expect(readdirSync(own())).toHaveLength(KEPT_COPIES);
    const others = readdirSync(path.join(dataDir, 'file-copies', other));
    expect(others).toHaveLength(1);
    expect(others[0]).toContain(otherCopy.copyId);
  }, 30_000);
});

describe('removeStaleTemporaries', () => {
  it('deletes what an interrupted write left, and nothing else', async () => {
    writeFileSync(path.join(serverDir, `.district.ini${TEMPORARY_PREFIX}abc123`), 'half');
    writeFileSync(path.join(serverDir, 'other.txt'), 'keep');
    const { files, captured } = build();

    expect(await files.removeStaleTemporaries()).toBe(1);

    expect(serverEntries().sort()).toEqual(['district.ini', 'other.txt']);
    expect(captured.lines()).toContainEqual(expect.objectContaining({ count: 1 }));
  });

  it('does nothing, and does not fail, when there is nothing to delete or no folder', async () => {
    const { files } = build();
    expect(await files.removeStaleTemporaries()).toBe(0);

    rmSync(serverDir, { recursive: true });
    expect(await files.removeStaleTemporaries()).toBe(0);
  });
});
