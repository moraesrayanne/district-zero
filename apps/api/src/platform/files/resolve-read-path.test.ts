import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileAccessError, resolveReadPath } from './index';

let base: string;
let root: string;
let outside: string;

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'dz-read-path-'));
  root = path.join(base, 'workshop');
  outside = path.join(base, 'secret');
  mkdirSync(path.join(root, 'content', 'mods'), { recursive: true });
  mkdirSync(outside);
  writeFileSync(path.join(root, 'content', 'mods', 'info.txt'), 'x');
  writeFileSync(path.join(outside, 'file.txt'), 'x');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function link(target: string, at: string): boolean {
  try {
    symlinkSync(target, at, 'dir');
    return true;
  } catch {
    return false; // Windows without the privilege to link.
  }
}

describe('resolveReadPath', () => {
  it('gives the real path of a file inside the root', async () => {
    const resolved = await resolveReadPath(root, 'content/mods/info.txt');

    expect(path.basename(resolved)).toBe('info.txt');
    expect(resolved.startsWith(path.join(base))).toBe(true);
  });

  it('takes the root itself', async () => {
    expect(path.basename(await resolveReadPath(root, '.'))).toBe('workshop');
  });

  it.each(['../secret/file.txt', 'content/../../secret/file.txt', '..\\secret\\file.txt', '..'])(
    'refuses %j, which goes up',
    async (relative) => {
      await expect(resolveReadPath(root, relative)).rejects.toBeInstanceOf(FileAccessError);
    },
  );

  it('refuses an absolute path, a drive and a NUL byte', async () => {
    await expect(resolveReadPath(root, path.join(outside, 'file.txt'))).rejects.toBeInstanceOf(
      FileAccessError,
    );
    await expect(resolveReadPath(root, '/etc/passwd')).rejects.toBeInstanceOf(FileAccessError);
    await expect(resolveReadPath(root, 'C:\\Windows\\win.ini')).rejects.toBeInstanceOf(
      FileAccessError,
    );
    await expect(resolveReadPath(root, 'content/\0x')).rejects.toBeInstanceOf(FileAccessError);
  });

  it('refuses a link that leads out of the root, and takes one that stays inside', async () => {
    if (!link(outside, path.join(root, 'escape'))) return;
    link(path.join(root, 'content'), path.join(root, 'inside'));

    await expect(resolveReadPath(root, 'escape/file.txt')).rejects.toBeInstanceOf(FileAccessError);
    expect(path.basename(await resolveReadPath(root, 'inside/mods/info.txt'))).toBe('info.txt');
  });

  it('lets the error of a missing file through, for the reader to handle', async () => {
    await expect(resolveReadPath(root, 'content/missing.txt')).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('does not put the path in the message', async () => {
    const error = await resolveReadPath(root, '../secret/file.txt').catch((e: unknown) => e);

    expect((error as Error).message).not.toContain(base);
  });
});
